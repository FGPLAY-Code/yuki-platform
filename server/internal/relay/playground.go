package relay

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/common/authctx"
	"yuki-platform/internal/metrics"
	"yuki-platform/internal/middleware"
	"yuki-platform/internal/service"
)

// PlaygroundChat 处理登录态的在线调试请求：无需 API Key，直接扣用户额度。
// 复用 OpenAI chat 协议与多协议上游适配器。
func (h *Handler) PlaygroundChat(c *gin.Context) {
	user := authctx.MustUser(c)
	requestID := middleware.RequestIDFrom(c)

	body, err := readBody(c)
	if err != nil {
		apperr.Abort(c, apperr.Invalid("请求体读取失败或超过 10MB"))
		return
	}
	var req chatRequest
	if err := json.Unmarshal(body, &req); err != nil || strings.TrimSpace(req.Model) == "" {
		apperr.Abort(c, apperr.Invalid("请求体不是合法的 chat 请求"))
		return
	}
	if len(req.Messages) == 0 {
		apperr.Abort(c, apperr.Invalid("messages 不能为空"))
		return
	}
	pricing, err := h.S.Pricing(c.Request.Context(), req.Model)
	if err != nil {
		apperr.Abort(c, err)
		return
	}

	requestStarted := time.Now()
	requestStatus := "error"
	channelType := 0
	promptTokens, completionTokens := 0, 0
	var chargedQuota int64
	defer func() {
		metrics.ObserveRequest("playground", req.Model, metrics.ChannelTypeLabel(channelType), requestStatus, time.Since(requestStarted))
		metrics.AddTokens("playground", req.Model, promptTokens, completionTokens)
		metrics.AddQuota(req.Model, chargedQuota)
	}()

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
	// tokenID=0：只扣用户额度，不校验 Key。
	hold, remaining, err := h.S.PreDeduct(c.Request.Context(), user.ID, 0, estimate, requestID)
	if err != nil {
		apperr.Abort(c, err)
		return
	}

	var downstreamBody map[string]any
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
		if !supportsChat(channel.Type) {
			exclude[channel.ID] = true
			continue
		}
		channelType = channel.Type
		key, err := h.S.DecryptChannelKey(channel)
		if err != nil {
			exclude[channel.ID] = true
			continue
		}
		prep, err := prepareChatUpstream(channel, key, upstreamModel, downstreamBody, req.Stream, maxTokens)
		if err != nil {
			exclude[channel.ID] = true
			continue
		}

		start := time.Now()
		resp, err := h.doUpstream(c.Request.Context(), prep, req.Stream, requestID)
		if err != nil {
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
			metrics.IncUpstreamErrorCode(channel.Type, resp.StatusCode)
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
			result := h.streamResponse(c, resp, *hold, channel.ID, channel.Type, "playground", req.Model, pricing, promptEstimate, start)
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
		normalized, usage, content, convErr := normalizeChatResponse(channel.Type, respBody, req.Model)
		if convErr != nil {
			latency := int(time.Since(start).Milliseconds())
			h.failRequest(c, *hold, channel.ID, req.Model, "上游响应解析失败", latency)
			apperr.Abort(c, apperr.E(502, apperr.CodeUpstreamError, "上游响应格式不受支持"))
			return
		}
		respBody = normalized
		promptTokens = usage.PromptTokens
		if promptTokens <= 0 {
			promptTokens = promptEstimate
		}
		completionTokens = usage.CompletionTokens
		usageSource := "upstream"
		if completionTokens <= 0 {
			completionTokens = estimateTextTokens(content)
			usageSource = "estimated"
		}
		actual := h.S.QuotaForTokens(pricing, promptTokens, completionTokens)
		latency := int(time.Since(start).Milliseconds())

		settleCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		charged, finalRemaining, settleErr := h.S.Settle(settleCtx, service.SettleInput{
			Hold: *hold, ActualQuota: actual,
			PromptTokens: promptTokens, CompletionTokens: completionTokens,
			ChannelID: channel.ID, ModelName: req.Model, RequestID: requestID,
			IP: c.ClientIP(), LatencyMs: latency,
			Content: service.PricingSnapshot(pricing) + "；protocol=playground；usage_source=" + usageSource,
		})
		cancel()
		if settleErr != nil {
			h.Log.Error("settle playground failed", "err", settleErr, "request_id", requestID)
			h.failRequest(c, *hold, channel.ID, req.Model, "结算失败", latency)
			apperr.Abort(c, apperr.Internal(settleErr))
			return
		}
		chargedQuota = charged
		requestStatus = "ok"
		c.Header("X-Yuki-Quota-Remaining", fmt.Sprintf("%d", finalRemaining))
		c.Data(200, "application/json; charset=utf-8", respBody)
		return
	}

	h.failRequest(c, *hold, 0, req.Model, "所有渠道尝试失败", 0)
	apperr.Abort(c, apperr.E(502, apperr.CodeUpstreamError, "所有上游渠道均不可用"))
}
