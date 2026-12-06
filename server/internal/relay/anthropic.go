package relay

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/common/authctx"
	"yuki-platform/internal/metrics"
	"yuki-platform/internal/middleware"
	"yuki-platform/internal/model"
	"yuki-platform/internal/service"
	"yuki-platform/internal/store"
)

// anthropicRequest 是 Claude Messages API 的最小可用子集。
type anthropicRequest struct {
	Model     string             `json:"model"`
	Messages  []anthropicMessage `json:"messages"`
	System    any                `json:"system"`
	MaxTokens int                `json:"max_tokens"`
	Stream    bool               `json:"stream"`
}

type anthropicMessage struct {
	Role    string `json:"role"`
	Content any    `json:"content"`
}

// AnthropicMessages 处理 /anthropic/v1/messages：接受 Claude 原生协议，
// 透传到 Claude 上游，按统一额度体系计费。Anthropic SDK 用 x-api-key 鉴权。
func (h *Handler) AnthropicMessages(c *gin.Context) {
	user := authctx.MustUser(c)
	token := authctx.MustToken(c)
	requestID := middleware.RequestIDFrom(c)

	body, err := readBody(c)
	if err != nil {
		apperr.Abort(c, apperr.Invalid("请求体读取失败或超过 10MB"))
		return
	}
	var req anthropicRequest
	if err := json.Unmarshal(body, &req); err != nil || strings.TrimSpace(req.Model) == "" {
		apperr.Abort(c, apperr.Invalid("请求体不是合法的 Anthropic messages 请求"))
		return
	}
	if len(req.Messages) == 0 {
		apperr.Abort(c, apperr.Invalid("messages 不能为空"))
		return
	}
	if req.MaxTokens <= 0 {
		apperr.Abort(c, apperr.Invalid("max_tokens 必须大于 0"))
		return
	}
	if len(req.Model) > maxModelNameLen {
		apperr.Abort(c, apperr.Invalid("模型名过长"))
		return
	}
	if !token.AllowsModel(req.Model) {
		apperr.Abort(c, apperr.E(404, apperr.CodeModelNotAvailable, "该 API Key 无权调用此模型"))
		return
	}

	requestStarted := time.Now()
	requestStatus := "error"
	channelType := 0
	promptTokens, completionTokens := 0, 0
	var chargedQuota int64
	metricModel := "unknown"
	defer func() {
		metrics.ObserveRequest("anthropic", metricModel, metrics.ChannelTypeLabel(channelType), requestStatus, time.Since(requestStarted))
		metrics.AddTokens("anthropic", metricModel, promptTokens, completionTokens)
		metrics.AddQuota(metricModel, chargedQuota)
	}()

	pricing, err := h.S.Pricing(c.Request.Context(), req.Model)
	if err != nil {
		apperr.Abort(c, err)
		return
	}
	metricModel = req.Model
	if err := checkModelStatus(pricing); err != nil {
		apperr.Abort(c, err)
		return
	}

	var rawBody map[string]any
	if err := json.Unmarshal(body, &rawBody); err != nil {
		apperr.Abort(c, apperr.Invalid("请求体格式错误"))
		return
	}
	promptEstimate := promptUpperBound(estimateAnthropicTokens(req.System, req.Messages), rawBody)
	if req.MaxTokens > maxRequestedTokens {
		apperr.Abort(c, apperr.Invalid("max_tokens 超出允许范围"))
		return
	}
	estimate := h.S.EstimateQuota(pricing, promptEstimate, req.MaxTokens)
	hold, remaining, err := h.acquireHold(c.Request.Context(), user.ID, token.ID, req.Model, requestID, promptEstimate+req.MaxTokens, estimate, false)
	if err != nil {
		apperr.Abort(c, err)
		return
	}

	exclude := map[uint64]bool{}
	attempts := int(h.S.SettingInt64(c.Request.Context(), "retry_times", int64(h.S.Cfg.RetryTimes)))
	if attempts < 0 {
		attempts = 0
	}
	// 非流式请求给整体超时，避免上游慢速滴流占用并发名额。
	upstreamCtx := c.Request.Context()
	if !req.Stream {
		var cancel context.CancelFunc
		upstreamCtx, cancel = context.WithTimeout(upstreamCtx, nonStreamTimeout)
		defer cancel()
	}
	claudeChannelSeen := false

	for attempt := 0; attempt <= attempts; attempt++ {
		if c.Request.Context().Err() != nil {
			h.failRequest(c, *hold, 0, req.Model, "客户端提前断开", 0)
			return
		}
		channel, upstreamModel, err := h.S.SelectChannel(c.Request.Context(), user.Group, req.Model, exclude)
		if err != nil {
			if attempt == 0 {
				h.failRequest(c, *hold, 0, req.Model, "没有可用渠道", 0)
				apperr.Abort(c, err)
				return
			}
			break
		}
		if channel.Type != model.ChannelTypeClaude {
			exclude[channel.ID] = true
			continue
		}
		claudeChannelSeen = true
		channelType = channel.Type
		key, err := h.S.DecryptChannelKey(channel)
		if err != nil {
			exclude[channel.ID] = true
			continue
		}

		upstreamBody := cloneMap(rawBody)
		upstreamBody["model"] = upstreamModel
		upstreamBody["max_tokens"] = req.MaxTokens
		upstreamBody["stream"] = req.Stream
		payload, err := json.Marshal(upstreamBody)
		if err != nil {
			h.failRequest(c, *hold, channel.ID, req.Model, "请求序列化失败", 0)
			apperr.Abort(c, apperr.Internal(err))
			return
		}
		version := strings.TrimSpace(c.GetHeader("anthropic-version"))
		if version == "" {
			version = "2023-06-01"
		}
		headers := map[string]string{
			"x-api-key":         key,
			"anthropic-version": version,
		}
		if beta := strings.TrimSpace(c.GetHeader("anthropic-beta")); beta != "" {
			headers["anthropic-beta"] = beta
		}
		prep := &upstreamRequest{URL: claudeMessagesURL(channel.BaseURL), Body: payload, Headers: headers}

		start := time.Now()
		resp, err := h.doUpstream(upstreamCtx, prep, req.Stream, requestID)
		if err != nil {
			h.Log.Warn("anthropic upstream request failed", "err", err, "channel", channel.ID, "attempt", attempt)
			metrics.IncUpstreamError(channel.Type, "connect")
			exclude[channel.ID] = true
			if attempt < attempts {
				if !sleepCtx(c.Request.Context(), backoff(attempt)) {
					break
				}
				continue
			}
			h.failRequest(c, *hold, channel.ID, req.Model, "上游连接失败", int(time.Since(start).Milliseconds()))
			apperr.Abort(c, apperr.E(502, apperr.CodeUpstreamError, "上游服务暂时不可用"))
			return
		}
		if resp.StatusCode >= 400 {
			errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 4*1024))
			_ = resp.Body.Close()
			status := resp.StatusCode
			h.logUpstreamRejection(channel.ID, status, errBody)
			metrics.IncUpstreamErrorCode(channel.Type, status)
			retryable := status >= 500 || status == 429 || status == 401 || status == 403 || status == 404
			if retryable && attempt < attempts {
				exclude[channel.ID] = true
				if !sleepCtx(c.Request.Context(), backoff(attempt)) {
					break
				}
				continue
			}
			latency := int(time.Since(start).Milliseconds())
			h.failRequest(c, *hold, channel.ID, req.Model, fmt.Sprintf("上游返回 %d", status), latency)
			if status >= 500 {
				apperr.Abort(c, apperr.E(502, apperr.CodeUpstreamError, "上游服务暂时不可用"))
			} else {
				apperr.Abort(c, apperr.E(400, apperr.CodeInvalidRequest, "上游拒绝了本次请求"))
			}
			return
		}

		if req.Stream {
			c.Header("X-Yuki-Quota-Remaining", fmt.Sprintf("%d", remaining))
			result := h.anthropicStream(c, resp, *hold, channel.ID, req.Model, pricing, promptEstimate, start)
			requestStatus = result.Status
			promptTokens, completionTokens = result.PromptTokens, result.CompletionTokens
			chargedQuota = result.Quota
			return
		}

		respBody, readErr := io.ReadAll(io.LimitReader(resp.Body, maxResponseBody))
		_ = resp.Body.Close()
		if readErr != nil {
			latency := int(time.Since(start).Milliseconds())
			h.failRequest(c, *hold, channel.ID, req.Model, "读取上游响应失败", latency)
			apperr.Abort(c, apperr.E(502, apperr.CodeUpstreamError, "上游响应读取失败"))
			return
		}
		var parsed struct {
			Model   string `json:"model"`
			Content []struct {
				Type string `json:"type"`
				Text string `json:"text"`
			} `json:"content"`
			Usage claudeUsage `json:"usage"`
		}
		if err := json.Unmarshal(respBody, &parsed); err != nil {
			latency := int(time.Since(start).Milliseconds())
			h.failRequest(c, *hold, channel.ID, req.Model, "上游响应解析失败", latency)
			apperr.Abort(c, apperr.E(502, apperr.CodeUpstreamError, "上游响应格式不受支持"))
			return
		}
		var content strings.Builder
		for _, block := range parsed.Content {
			if block.Type == "text" {
				content.WriteString(block.Text)
			}
		}
		promptTokens = parsed.Usage.InputTokens
		if promptTokens <= 0 {
			promptTokens = promptEstimate
		}
		completionTokens = parsed.Usage.OutputTokens
		usageSource := "upstream"
		if completionTokens <= 0 {
			completionTokens = estimateTextTokens(content.String())
			usageSource = "estimated"
		}
		actual := h.S.QuotaForTokens(pricing, promptTokens, completionTokens)
		costQuota := h.S.CostForTokens(pricing, promptTokens, completionTokens)
		latency := int(time.Since(start).Milliseconds())

		if updated := rewriteModel(respBody, req.Model); updated != nil {
			respBody = updated
		}
		settleCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		charged, finalRemaining, settleErr := h.S.Settle(settleCtx, service.SettleInput{
			Hold: *hold, ActualQuota: actual, CostQuota: costQuota, Pricing: pricing,
			PromptTokens: promptTokens, CompletionTokens: completionTokens,
			ChannelID: channel.ID, ModelName: req.Model, RequestID: requestID,
			IP: c.ClientIP(), LatencyMs: latency,
			Content: service.PricingSnapshot(pricing) + "；protocol=anthropic；usage_source=" + usageSource,
		})
		cancel()
		if settleErr != nil {
			if quota, ok := h.settleUncertain(requestID); ok {
				h.Log.Warn("settle (anthropic) reported error but log exists; skip refund",
					"request_id", requestID, "err", settleErr, "quota", quota)
				chargedQuota = quota
				requestStatus = "ok"
				c.Data(http.StatusOK, "application/json; charset=utf-8", respBody)
				return
			}
			h.Log.Error("settle anthropic failed", "err", settleErr, "request_id", requestID)
			h.failRequest(c, *hold, channel.ID, req.Model, "结算失败", latency)
			apperr.Abort(c, apperr.Internal(settleErr))
			return
		}
		chargedQuota = charged
		requestStatus = "ok"
		c.Header("X-Yuki-Quota-Remaining", fmt.Sprintf("%d", finalRemaining))
		c.Data(http.StatusOK, "application/json; charset=utf-8", respBody)
		return
	}

	reason := "所有渠道尝试失败"
	if !claudeChannelSeen {
		reason = "没有可用的 Claude 协议渠道"
	}
	h.failRequest(c, *hold, 0, req.Model, reason, 0)
	if !claudeChannelSeen {
		apperr.Abort(c, apperr.E(404, apperr.CodeModelNotAvailable, "该模型没有可用的 Claude 协议渠道"))
		return
	}
	apperr.Abort(c, apperr.E(502, apperr.CodeUpstreamError, "所有上游渠道均不可用"))
}

// anthropicStream 原样转发 Anthropic SSE（保留 event: 行），仅改写模型名并统计用量。
func (h *Handler) anthropicStream(
	c *gin.Context,
	resp *http.Response,
	hold store.Hold,
	channelID uint64,
	downstreamModel string,
	pricing *model.ModelPricing,
	promptEstimate int,
	start time.Time,
) streamResult {
	defer resp.Body.Close()
	requestID := middleware.RequestIDFrom(c)
	metrics.StreamStarted()
	defer metrics.StreamFinished()

	c.Header("Content-Type", "text/event-stream; charset=utf-8")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	c.Header("X-Accel-Buffering", "no")
	c.Status(http.StatusOK)

	flusher, ok := c.Writer.(http.Flusher)
	if !ok {
		c.Writer.WriteHeader(http.StatusInternalServerError)
		return streamResult{Status: "error"}
	}

	reader := bufio.NewReader(resp.Body)
	var usage claudeUsage
	var content strings.Builder
	streamErr := ""
	wroteAny := false
	eventName := ""
	terminal := false

	lastRenew := time.Now()
	for {
		// 长流式请求定期续期 hold，避免被巡检误判为已放弃。
		if time.Since(lastRenew) >= holdRenewInterval {
			renewCtx, renewCancel := context.WithTimeout(context.Background(), 3*time.Second)
			if renewed, renewErr := h.S.RenewHold(renewCtx, hold); renewErr != nil {
				h.Log.Warn("renew hold failed", "request_id", requestID, "err", renewErr)
			} else {
				hold = renewed
			}
			renewCancel()
			lastRenew = time.Now()
		}
		line, err := reader.ReadString('\n')
		if len(line) > 0 {
			trimmed := strings.TrimRight(line, "\r\n")
			switch {
			case strings.HasPrefix(trimmed, "event:"):
				eventName = strings.TrimSpace(strings.TrimPrefix(trimmed, "event:"))
				_, _ = c.Writer.WriteString(trimmed + "\n")
				flusher.Flush()
			case strings.HasPrefix(trimmed, "data:"):
				payload := strings.TrimSpace(strings.TrimPrefix(trimmed, "data:"))
				if payload != "" {
					var obj map[string]any
					if json.Unmarshal([]byte(payload), &obj) == nil {
						var ev struct {
							Type    string `json:"type"`
							Message struct {
								Model string      `json:"model"`
								Usage claudeUsage `json:"usage"`
							} `json:"message"`
							Delta struct {
								Type string `json:"type"`
								Text string `json:"text"`
							} `json:"delta"`
							Usage claudeUsage `json:"usage"`
						}
						_ = json.Unmarshal([]byte(payload), &ev)
						switch eventName {
						case "message_start":
							if ev.Message.Usage.InputTokens > 0 {
								usage.InputTokens = ev.Message.Usage.InputTokens
							}
							if message, ok := obj["message"].(map[string]any); ok {
								message["model"] = downstreamModel
								if encoded, err := json.Marshal(obj); err == nil {
									payload = string(encoded)
								}
							}
						case "content_block_delta":
							if ev.Delta.Type == "text_delta" {
								content.WriteString(ev.Delta.Text)
							}
						case "message_delta":
							if ev.Usage.OutputTokens > 0 {
								usage.OutputTokens = ev.Usage.OutputTokens
							}
						case "message_stop":
							terminal = true
						}
					}
					if !wroteAny {
						metrics.ObserveTTFT("anthropic", time.Since(start))
					}
					_, _ = c.Writer.WriteString("data: " + payload + "\n\n")
					flusher.Flush()
					wroteAny = true
				}
			case trimmed == "":
				// 事件结束空行由 data 分支补齐
			case strings.HasPrefix(trimmed, ":"):
				_, _ = c.Writer.WriteString(trimmed + "\n")
				flusher.Flush()
			}
		}
		if err != nil {
			if !errors.Is(err, io.EOF) {
				streamErr = err.Error()
			}
			break
		}
		if terminal {
			break
		}
	}

	latency := int(time.Since(start).Milliseconds())
	promptTokens := usage.InputTokens
	if promptTokens <= 0 {
		promptTokens = promptEstimate
	}
	completionTokens := usage.OutputTokens
	usageSource := "upstream"
	if completionTokens <= 0 {
		completionTokens = estimateTextTokens(content.String())
		usageSource = "estimated"
	}

	settleCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if !wroteAny && streamErr != "" {
		h.failRequest(c, hold, channelID, downstreamModel, "流式上游中断："+streamErr, latency)
		return streamResult{Status: "error", PromptTokens: promptTokens, CompletionTokens: completionTokens}
	}
	if clientGone(c) {
		streamErr = "客户端断开"
	}
	actual := h.S.QuotaForTokens(pricing, promptTokens, completionTokens)
	costQuota := h.S.CostForTokens(pricing, promptTokens, completionTokens)
	charged, _, settleErr := h.S.Settle(settleCtx, service.SettleInput{
		Hold: hold, ActualQuota: actual, CostQuota: costQuota, Pricing: pricing,
		PromptTokens: promptTokens, CompletionTokens: completionTokens,
		ChannelID: channelID, ModelName: downstreamModel, RequestID: requestID,
		IP: c.ClientIP(), LatencyMs: latency,
		Content: service.PricingSnapshot(pricing) + "；protocol=anthropic；usage_source=" + usageSource,
	})
	if settleErr != nil {
		if quota, ok := h.settleUncertain(requestID); ok {
			h.Log.Warn("settle (anthropic stream) reported error but log exists; skip refund",
				"request_id", requestID, "err", settleErr, "quota", quota)
			return streamResult{
				Status: "ok", PromptTokens: promptTokens,
				CompletionTokens: completionTokens, Quota: quota,
			}
		}
		h.Log.Error("settle anthropic stream failed", "err", settleErr, "request_id", requestID)
		h.failRequest(c, hold, channelID, downstreamModel, "结算失败", latency)
		return streamResult{Status: "error", PromptTokens: promptTokens, CompletionTokens: completionTokens}
	}
	if streamErr != "" {
		h.Log.Warn("anthropic stream ended abnormally", "request_id", requestID, "err", streamErr)
	}
	return streamResult{
		Status: "ok", PromptTokens: promptTokens,
		CompletionTokens: completionTokens, Quota: charged,
	}
}

func estimateAnthropicTokens(system any, messages []anthropicMessage) int {
	total := 4 + estimateTextTokens(contentText(system)) + mediaBlockTokens(system)
	for _, msg := range messages {
		total += 4 + estimateTextTokens(contentText(msg.Content)) + mediaBlockTokens(msg.Content)
	}
	if total < 1 {
		return 1
	}
	return total
}

// mediaBlockTokens 给图片/文件等非文本块一个保守上界，避免 base64 内容按 0 token 通过预检。
func mediaBlockTokens(content any) int {
	parts, ok := content.([]any)
	if !ok {
		return 0
	}
	total := 0
	for _, part := range parts {
		m, ok := part.(map[string]any)
		if !ok {
			continue
		}
		switch m["type"] {
		case "image", "document", "file", "input_image", "image_url":
			total += imagePromptTokens
		}
	}
	return total
}
