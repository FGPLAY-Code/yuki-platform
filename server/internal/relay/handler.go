package relay

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"time"
	"unicode"

	"github.com/gin-gonic/gin"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/common/authctx"
	"yuki-platform/internal/middleware"
	"yuki-platform/internal/model"
	"yuki-platform/internal/service"
	"yuki-platform/internal/store"
)

const (
	maxRequestBody = 10 << 20
	// 单次请求最多向下游写出的响应体。
	maxResponseBody = 32 << 20
)

// Handler 是 OpenAI 兼容数据面的入口。
type Handler struct {
	S      *service.Service
	Log    *slog.Logger
	client *http.Client
}

func New(s *service.Service, log *slog.Logger) *Handler {
	transport := &http.Transport{
		Proxy:                 http.ProxyFromEnvironment,
		DialContext:           (&net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
		TLSHandshakeTimeout:   10 * time.Second,
		ResponseHeaderTimeout: 90 * time.Second,
		MaxIdleConnsPerHost:   20,
		IdleConnTimeout:       90 * time.Second,
	}
	return &Handler{S: s, Log: log, client: &http.Client{Transport: transport}}
}

// ChatCompletions 处理 /v1/chat/completions（流式 + 非流式）。
func (h *Handler) ChatCompletions(c *gin.Context) {
	user := authctx.MustUser(c)
	token := authctx.MustToken(c)
	requestID := middleware.RequestIDFrom(c)

	body, err := readBody(c)
	if err != nil {
		apperr.Abort(c, apperr.Invalid("请求体读取失败或超过 10MB"))
		return
	}
	var req chatRequest
	if err := json.Unmarshal(body, &req); err != nil || strings.TrimSpace(req.Model) == "" {
		apperr.Abort(c, apperr.Invalid("请求体不是合法的 OpenAI chat 请求"))
		return
	}
	if !token.AllowsModel(req.Model) {
		apperr.Abort(c, apperr.E(404, apperr.CodeModelNotAvailable, "该 API Key 无权调用此模型"))
		return
	}

	pricing, err := h.S.Pricing(c.Request.Context(), req.Model)
	if err != nil {
		apperr.Abort(c, err)
		return
	}

	promptEstimate := estimatePromptTokens(req.Messages)
	maxTokens := h.S.Cfg.DefaultMaxTokens
	if req.MaxTokens != nil && *req.MaxTokens > 0 {
		maxTokens = *req.MaxTokens
	}
	if req.MaxCompletionTokens != nil && *req.MaxCompletionTokens > 0 {
		maxTokens = *req.MaxCompletionTokens
	}
	estimate := h.S.EstimateQuota(pricing, promptEstimate, maxTokens)

	if err := h.S.QuotaPrecheck(c.Request.Context(), user.ID, estimate); err != nil {
		apperr.Abort(c, err)
		return
	}
	hold, remaining, err := h.S.PreDeduct(c.Request.Context(), user.ID, token.ID, estimate, requestID)
	if err != nil {
		apperr.Abort(c, err)
		return
	}

	downstreamBody := make(map[string]any)
	if err := json.Unmarshal(body, &downstreamBody); err != nil {
		h.failRequest(c, *hold, 0, req.Model, "请求体解析失败", 0)
		apperr.Abort(c, apperr.Invalid("请求体格式错误"))
		return
	}
	if req.Stream {
		opts, _ := downstreamBody["stream_options"].(map[string]any)
		if opts == nil {
			opts = map[string]any{}
			downstreamBody["stream_options"] = opts
		}
		if _, ok := opts["include_usage"]; !ok {
			opts["include_usage"] = true
		}
	}

	exclude := map[uint64]bool{}
	attempts := int(h.S.SettingInt64(c.Request.Context(), "retry_times", int64(h.S.Cfg.RetryTimes)))
	if attempts < 0 {
		attempts = 0
	}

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
		if !supportedChannel(channel.Type) {
			exclude[channel.ID] = true
			continue
		}

		upstreamBody := cloneMap(downstreamBody)
		upstreamBody["model"] = upstreamModel
		payload, err := json.Marshal(upstreamBody)
		if err != nil {
			h.failRequest(c, *hold, channel.ID, req.Model, "请求序列化失败", 0)
			apperr.Abort(c, apperr.Internal(err))
			return
		}
		key, err := h.S.DecryptChannelKey(channel)
		if err != nil {
			h.Log.Error("decrypt channel key failed", "err", err, "channel", channel.ID)
			exclude[channel.ID] = true
			continue
		}

		start := time.Now()
		resp, err := h.doUpstream(c.Request.Context(), channel, "/chat/completions", key, payload, req.Stream, requestID)
		if err != nil {
			h.Log.Warn("upstream request failed", "err", err, "channel", channel.ID, "attempt", attempt)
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
			_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 64*1024))
			_ = resp.Body.Close()
			status := resp.StatusCode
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
			h.streamResponse(c, resp, *hold, channel.ID, req.Model, pricing, promptEstimate, start)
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

		var usage Usage
		var content string
		_ = json.Unmarshal(respBody, &usage)
		var parsed upstreamChunk
		if err := json.Unmarshal(respBody, &parsed); err == nil && len(parsed.Choices) > 0 {
			content = parsed.Choices[0].Message.Content
			if parsed.Usage != nil {
				usage = *parsed.Usage
			}
		}
		promptTokens := usage.PromptTokens
		if promptTokens <= 0 {
			promptTokens = promptEstimate
		}
		completionTokens := usage.CompletionTokens
		usageSource := "upstream"
		if completionTokens <= 0 {
			completionTokens = estimateTextTokens(content)
			usageSource = "estimated"
		}
		actual := h.S.QuotaForTokens(pricing, promptTokens, completionTokens)
		latency := int(time.Since(start).Milliseconds())

		// 隐藏上游模型名。
		if updated := rewriteModel(respBody, req.Model); updated != nil {
			respBody = updated
		}

		settleCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		charged, finalRemaining, settleErr := h.S.Settle(settleCtx, service.SettleInput{
			Hold: *hold, ActualQuota: actual,
			PromptTokens: promptTokens, CompletionTokens: completionTokens,
			ChannelID: channel.ID, ModelName: req.Model, RequestID: requestID,
			IP: c.ClientIP(), LatencyMs: latency,
			Content: service.PricingSnapshot(pricing) + "；usage_source=" + usageSource,
		})
		cancel()
		if settleErr != nil {
			h.Log.Error("settle failed", "err", settleErr, "request_id", requestID)
			h.failRequest(c, *hold, channel.ID, req.Model, "结算失败", latency)
			apperr.Abort(c, apperr.Internal(settleErr))
			return
		}
		_ = charged
		c.Header("X-Yuki-Quota-Remaining", fmt.Sprintf("%d", finalRemaining))
		c.Data(http.StatusOK, "application/json; charset=utf-8", respBody)
		return
	}

	h.failRequest(c, *hold, 0, req.Model, "所有渠道尝试失败", 0)
	apperr.Abort(c, apperr.E(502, apperr.CodeUpstreamError, "所有上游渠道均不可用"))
}

// Embeddings 处理 /v1/embeddings。
func (h *Handler) Embeddings(c *gin.Context) {
	user := authctx.MustUser(c)
	token := authctx.MustToken(c)
	requestID := middleware.RequestIDFrom(c)

	body, err := readBody(c)
	if err != nil {
		apperr.Abort(c, apperr.Invalid("请求体读取失败或超过 10MB"))
		return
	}
	var req embeddingRequest
	if err := json.Unmarshal(body, &req); err != nil || strings.TrimSpace(req.Model) == "" {
		apperr.Abort(c, apperr.Invalid("请求体不是合法的 embeddings 请求"))
		return
	}
	if !token.AllowsModel(req.Model) {
		apperr.Abort(c, apperr.E(404, apperr.CodeModelNotAvailable, "该 API Key 无权调用此模型"))
		return
	}
	pricing, err := h.S.Pricing(c.Request.Context(), req.Model)
	if err != nil {
		apperr.Abort(c, err)
		return
	}
	promptEstimate := estimateInputTokens(req.Input)
	estimate := h.S.QuotaForTokens(pricing, promptEstimate, 0)
	if err := h.S.QuotaPrecheck(c.Request.Context(), user.ID, estimate); err != nil {
		apperr.Abort(c, err)
		return
	}
	hold, _, err := h.S.PreDeduct(c.Request.Context(), user.ID, token.ID, estimate, requestID)
	if err != nil {
		apperr.Abort(c, err)
		return
	}

	var payload map[string]any
	if err := json.Unmarshal(body, &payload); err != nil {
		apperr.Abort(c, apperr.Invalid("请求体格式错误"))
		return
	}
	exclude := map[uint64]bool{}
	attempts := int(h.S.SettingInt64(c.Request.Context(), "retry_times", int64(h.S.Cfg.RetryTimes)))
	for attempt := 0; attempt <= attempts; attempt++ {
		channel, upstreamModel, err := h.S.SelectChannel(c.Request.Context(), user.Group, req.Model, exclude)
		if err != nil {
			if attempt == 0 {
				h.failRequest(c, *hold, 0, req.Model, "没有可用渠道", 0)
				apperr.Abort(c, err)
				return
			}
			break
		}
		if !supportedChannel(channel.Type) {
			exclude[channel.ID] = true
			continue
		}
		payload["model"] = upstreamModel
		encoded, _ := json.Marshal(payload)
		key, err := h.S.DecryptChannelKey(channel)
		if err != nil {
			exclude[channel.ID] = true
			continue
		}
		start := time.Now()
		resp, err := h.doUpstream(c.Request.Context(), channel, "/embeddings", key, encoded, false, requestID)
		if err != nil {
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
			_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 64*1024))
			_ = resp.Body.Close()
			if (resp.StatusCode >= 500 || resp.StatusCode == 429) && attempt < attempts {
				exclude[channel.ID] = true
				if !sleepCtx(c.Request.Context(), backoff(attempt)) {
					break
				}
				continue
			}
			h.failRequest(c, *hold, channel.ID, req.Model,
				fmt.Sprintf("上游返回 %d", resp.StatusCode), int(time.Since(start).Milliseconds()))
			apperr.Abort(c, apperr.E(502, apperr.CodeUpstreamError, "上游服务暂时不可用"))
			return
		}
		respBody, readErr := io.ReadAll(io.LimitReader(resp.Body, maxResponseBody))
		_ = resp.Body.Close()
		if readErr != nil {
			h.failRequest(c, *hold, channel.ID, req.Model, "读取上游响应失败", int(time.Since(start).Milliseconds()))
			apperr.Abort(c, apperr.E(502, apperr.CodeUpstreamError, "上游响应读取失败"))
			return
		}
		var usage Usage
		_ = json.Unmarshal(respBody, &usage)
		promptTokens := usage.PromptTokens
		if promptTokens <= 0 {
			promptTokens = promptEstimate
		}
		actual := h.S.QuotaForTokens(pricing, promptTokens, 0)
		latency := int(time.Since(start).Milliseconds())

		if updated := rewriteModel(respBody, req.Model); updated != nil {
			respBody = updated
		}
		settleCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		_, finalRemaining, settleErr := h.S.Settle(settleCtx, service.SettleInput{
			Hold: *hold, ActualQuota: actual,
			PromptTokens: promptTokens, ChannelID: channel.ID,
			ModelName: req.Model, RequestID: requestID, IP: c.ClientIP(),
			LatencyMs: latency, Content: service.PricingSnapshot(pricing),
		})
		cancel()
		if settleErr != nil {
			h.Log.Error("settle embeddings failed", "err", settleErr, "request_id", requestID)
			h.failRequest(c, *hold, channel.ID, req.Model, "结算失败", latency)
			apperr.Abort(c, apperr.Internal(settleErr))
			return
		}
		c.Header("X-Yuki-Quota-Remaining", fmt.Sprintf("%d", finalRemaining))
		c.Data(http.StatusOK, "application/json; charset=utf-8", respBody)
		return
	}

	h.failRequest(c, *hold, 0, req.Model, "所有渠道尝试失败", 0)
	apperr.Abort(c, apperr.E(502, apperr.CodeUpstreamError, "所有上游渠道均不可用"))
}

// Models 聚合当前分组可用模型。
func (h *Handler) Models(c *gin.Context) {
	user := authctx.MustUser(c)
	names, err := h.S.ListModels(c.Request.Context(), user.Group)
	if err != nil {
		apperr.Abort(c, err)
		return
	}
	created := time.Now().Unix()
	data := make([]gin.H, 0, len(names))
	for _, name := range names {
		data = append(data, gin.H{
			"id": name, "object": "model", "created": created, "owned_by": "yuki",
		})
	}
	if self, err := h.S.Self(c.Request.Context(), user.ID); err == nil {
		c.Header("X-Yuki-Quota-Remaining", fmt.Sprintf("%d", self.Quota))
	}
	c.JSON(http.StatusOK, gin.H{"object": "list", "data": data})
}

// ── 内部辅助 ─────────────────────────────────────────────

func supportedChannel(t int) bool {
	return t == model.ChannelTypeOpenAI || t == model.ChannelTypeCustom
}

func (h *Handler) doUpstream(ctx context.Context, ch *model.Channel, endpoint, key string, payload []byte, stream bool, requestID string) (*http.Response, error) {
	target, err := upstreamURL(ch.BaseURL, endpoint)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+key)
	req.Header.Set("User-Agent", "Yuki/0.1")
	if stream {
		req.Header.Set("Accept", "text/event-stream")
	} else {
		req.Header.Set("Accept", "application/json")
	}
	if requestID != "" {
		req.Header.Set("X-Yuki-Trace", requestID)
	}
	return h.client.Do(req)
}

func (h *Handler) streamResponse(
	c *gin.Context,
	resp *http.Response,
	hold store.Hold,
	channelID uint64,
	downstreamModel string,
	pricing *model.ModelPricing,
	promptEstimate int,
	start time.Time,
) {
	defer resp.Body.Close()
	requestID := middleware.RequestIDFrom(c)

	c.Header("Content-Type", "text/event-stream; charset=utf-8")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	c.Header("X-Accel-Buffering", "no")
	c.Status(http.StatusOK)

	flusher, ok := c.Writer.(http.Flusher)
	if !ok {
		c.Writer.WriteHeader(http.StatusInternalServerError)
		return
	}

	source := io.Reader(resp.Body)
	reader := bufio.NewReader(source)
	var usage Usage
	var completionBuf strings.Builder
	streamErr := ""
	wroteAny := false

	for {
		line, err := reader.ReadString('\n')
		if len(line) > 0 {
			trimmed := strings.TrimRight(line, "\r\n")
			if strings.HasPrefix(trimmed, "data:") {
				payload := strings.TrimSpace(strings.TrimPrefix(trimmed, "data:"))
				if payload == "[DONE]" {
					_, _ = c.Writer.WriteString("data: [DONE]\n\n")
					flusher.Flush()
					wroteAny = true
				} else if payload != "" {
					var obj map[string]any
					if json.Unmarshal([]byte(payload), &obj) == nil {
						var chunk upstreamChunk
						_ = json.Unmarshal([]byte(payload), &chunk)
						if chunk.Usage != nil {
							usage = *chunk.Usage
						}
						for _, choice := range chunk.Choices {
							completionBuf.WriteString(choice.Delta.Content)
							completionBuf.WriteString(choice.Delta.ReasoningContent)
						}
						obj["model"] = downstreamModel
						if encoded, err := json.Marshal(obj); err == nil {
							_, _ = c.Writer.WriteString("data: " + string(encoded) + "\n\n")
							flusher.Flush()
							wroteAny = true
						}
					} else {
						_, _ = c.Writer.WriteString(line)
						flusher.Flush()
					}
				}
			} else if trimmed == "" {
				// 保留 SSE 事件分隔空行
			} else if strings.HasPrefix(trimmed, ":") {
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
	}

	latency := int(time.Since(start).Milliseconds())
	promptTokens := usage.PromptTokens
	if promptTokens <= 0 {
		promptTokens = promptEstimate
	}
	completionTokens := usage.CompletionTokens
	usageSource := "upstream"
	if completionTokens <= 0 {
		completionTokens = estimateTextTokens(completionBuf.String())
		usageSource = "estimated"
	}

	settleCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if !wroteAny && streamErr != "" {
		h.failRequest(c, hold, channelID, downstreamModel, "流式上游中断："+streamErr, latency)
		return
	}
	if clientGone(c) {
		// 客户端断开：按已产生的用量结算，避免继续向上游拉流。
		streamErr = "客户端断开"
	}
	actual := h.S.QuotaForTokens(pricing, promptTokens, completionTokens)
	_, _, settleErr := h.S.Settle(settleCtx, service.SettleInput{
		Hold: hold, ActualQuota: actual,
		PromptTokens: promptTokens, CompletionTokens: completionTokens,
		ChannelID: channelID, ModelName: downstreamModel, RequestID: requestID,
		IP: c.ClientIP(), LatencyMs: latency,
		Content: service.PricingSnapshot(pricing) + "；usage_source=" + usageSource,
	})
	if settleErr != nil {
		h.Log.Error("settle stream failed", "err", settleErr, "request_id", requestID)
		h.failRequest(c, hold, channelID, downstreamModel, "结算失败", latency)
		return
	}
	if streamErr != "" {
		h.Log.Warn("stream ended abnormally", "request_id", requestID, "err", streamErr)
	}
}

func (h *Handler) failRequest(c *gin.Context, hold store.Hold, channelID uint64, modelName, reason string, latency int) {
	settleCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	err := h.S.Fail(settleCtx, service.FailInput{
		Hold: hold, ChannelID: channelID, ModelName: modelName,
		RequestID: hold.RequestID, IP: c.ClientIP(), LatencyMs: latency, Content: reason,
	})
	if err != nil {
		h.Log.Error("refund failed", "err", err, "request_id", hold.RequestID)
	}
}

func readBody(c *gin.Context) ([]byte, error) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxRequestBody)
	return io.ReadAll(c.Request.Body)
}

func cloneMap(in map[string]any) map[string]any {
	out := make(map[string]any, len(in))
	for k, v := range in {
		out[k] = v
	}
	return out
}

func upstreamURL(base, endpoint string) (string, error) {
	base = strings.TrimRight(strings.TrimSpace(base), "/")
	if base == "" {
		return "", errors.New("empty base url")
	}
	if strings.HasSuffix(base, "/v1") {
		return base + endpoint, nil
	}
	return base + "/v1" + endpoint, nil
}

func rewriteModel(body []byte, modelName string) []byte {
	var obj map[string]any
	if err := json.Unmarshal(body, &obj); err != nil {
		return nil
	}
	obj["model"] = modelName
	encoded, err := json.Marshal(obj)
	if err != nil {
		return nil
	}
	return encoded
}

func backoff(attempt int) time.Duration {
	switch attempt {
	case 0:
		return 300 * time.Millisecond
	case 1:
		return time.Second
	default:
		return 3 * time.Second
	}
}

func sleepCtx(ctx context.Context, d time.Duration) bool {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
		return true
	}
}

func clientGone(c *gin.Context) bool {
	select {
	case <-c.Request.Context().Done():
		return true
	default:
		return false
	}
}

func estimatePromptTokens(messages []chatMessage) int {
	total := 0
	for _, msg := range messages {
		total += 4
		switch content := msg.Content.(type) {
		case string:
			total += estimateTextTokens(content)
		case []any:
			for _, part := range content {
				if m, ok := part.(map[string]any); ok {
					if text, ok := m["text"].(string); ok {
						total += estimateTextTokens(text)
					}
				}
			}
		}
	}
	if total < 1 {
		return 1
	}
	return total
}

func estimateInputTokens(input any) int {
	switch v := input.(type) {
	case string:
		return estimateTextTokens(v)
	case []any:
		total := 0
		for _, item := range v {
			if s, ok := item.(string); ok {
				total += estimateTextTokens(s)
			}
		}
		if total < 1 {
			return 1
		}
		return total
	case []string:
		total := 0
		for _, s := range v {
			total += estimateTextTokens(s)
		}
		if total < 1 {
			return 1
		}
		return total
	default:
		return 1
	}
}

// estimateTextTokens 对 CJK 按 1 token/字，其他按 4 字符/token 粗略估算。
func estimateTextTokens(text string) int {
	cjk, other := 0, 0
	for _, r := range text {
		switch {
		case unicode.Is(unicode.Han, r),
			unicode.Is(unicode.Hiragana, r),
			unicode.Is(unicode.Katakana, r),
			unicode.Is(unicode.Hangul, r):
			cjk++
		default:
			other++
		}
	}
	est := cjk + other/4
	if est < 1 && (cjk+other) > 0 {
		return 1
	}
	return est
}
