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
	"yuki-platform/internal/metrics"
	"yuki-platform/internal/middleware"
	"yuki-platform/internal/model"
	"yuki-platform/internal/service"
	"yuki-platform/internal/store"
)

const (
	maxRequestBody = 10 << 20
	// 单次请求最多向下游写出的响应体。
	maxResponseBody = 32 << 20
	// 单次请求允许声明的最大输出 token；超过直接拒绝，避免预扣额溢出或被高估。
	maxRequestedTokens = 262144
	// 非流式请求的整体超时：防止上游发完响应头后慢速滴流长期占用并发名额。
	nonStreamTimeout = 5 * time.Minute
	// 单行 SSE 事件的上限，防止上游发送超长行把内存打爆。
	maxSSELineBytes = 1 << 20
	// 长流式请求的 hold 续期间隔：hold 15 分钟未续期会被巡检当成放弃。
	holdRenewInterval = 5 * time.Minute
	// 模型名长度上限，与 model_pricings.model_name 列宽一致。
	maxModelNameLen = 64
	// 单个图片/文件/音频块计入 prompt 估算的上界（vision 计费按图块算，
	// 不能让 base64 图片按 0 token 过预检，否则结算会被预扣上界截断而少收）。
	imagePromptTokens = 16384
)

// Handler 是 OpenAI 兼容数据面的入口。
type Handler struct {
	S      *service.Service
	Log    *slog.Logger
	client *http.Client
}

// settleUncertain 在 Settle 返回错误时确认流水是否已落库。
// 提交成功但连接中断会返回 error，这时不能再回冲，否则等于二次入账。
func (h *Handler) settleUncertain(requestID string) (int64, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	return h.S.SettledCharge(ctx, requestID)
}

// acquireHold 预扣余额；Tide Plan 端点且免费额度能覆盖整次请求时返回零预扣 hold，
// 这样余额为 0 的用户也能使用每日免费额度。
func (h *Handler) acquireHold(ctx context.Context, userID, tokenID uint64, modelName, requestID string, estimatedTokens int, estimate int64, planScope bool) (*store.Hold, int64, error) {
	if planScope && h.S.IsPlanModel(modelName) {
		status, err := h.S.PlanStatus(ctx, userID)
		if err == nil && status.RemainingTokens >= int64(estimatedTokens) {
			now := time.Now().UTC()
			return &store.Hold{
				RequestID: requestID,
				UserID:    userID,
				TokenID:   tokenID,
				Estimate:  0,
				CreatedAt: now.Unix(),
				ExpiresAt: now.Add(15 * time.Minute).Unix(),
			}, h.S.Balance(ctx, userID), nil
		}
	}
	if err := h.S.QuotaPrecheck(ctx, userID, estimate); err != nil {
		return nil, 0, err
	}
	return h.S.PreDeduct(ctx, userID, tokenID, estimate, requestID)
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
	if len(req.Model) > maxModelNameLen {
		apperr.Abort(c, apperr.Invalid("模型名过长"))
		return
	}
	if !token.AllowsModel(req.Model) {
		apperr.Abort(c, apperr.E(404, apperr.CodeModelNotAvailable, "该 API Key 无权调用此模型"))
		return
	}
	// Tide Plan 端点只提供套餐模型；其他模型请走 /v1。
	planScope := c.GetBool(middleware.PlanScopeKey)
	if planScope && !h.S.IsPlanModel(req.Model) {
		apperr.Abort(c, apperr.E(404, apperr.CodeModelNotAvailable, "该端点仅提供 Tide Plan 套餐模型"))
		return
	}

	requestStarted := time.Now()
	requestStatus := "error"
	channelType := 0
	promptTokens, completionTokens := 0, 0
	var chargedQuota int64
	// 模型标签在定价校验通过后才写入，未知/非法模型统一记到 unknown，
	// 避免任意模型名进入 Prometheus 标签造成无界基数。
	metricModel := "unknown"
	defer func() {
		metrics.ObserveRequest("openai", metricModel, metrics.ChannelTypeLabel(channelType), requestStatus, time.Since(requestStarted))
		metrics.AddTokens("openai", metricModel, promptTokens, completionTokens)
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

	downstreamBody := make(map[string]any)
	if err := json.Unmarshal(body, &downstreamBody); err != nil {
		apperr.Abort(c, apperr.Invalid("请求体格式错误"))
		return
	}

	promptEstimate := promptUpperBound(estimatePromptTokens(req.Messages), downstreamBody)
	maxTokens := h.S.Cfg.DefaultMaxTokens
	if req.MaxTokens != nil && *req.MaxTokens > 0 {
		maxTokens = *req.MaxTokens
	}
	if req.MaxCompletionTokens != nil && *req.MaxCompletionTokens > 0 {
		maxTokens = *req.MaxCompletionTokens
	}
	if maxTokens > maxRequestedTokens {
		apperr.Abort(c, apperr.Invalid("max_tokens 超出允许范围"))
		return
	}
	estimate := h.S.EstimateQuota(pricing, promptEstimate, maxTokens)

	hold, remaining, err := h.acquireHold(c.Request.Context(), user.ID, token.ID, req.Model, requestID, promptEstimate+maxTokens, estimate, planScope)
	if err != nil {
		apperr.Abort(c, err)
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

	// 非流式请求给一个整体超时，避免上游慢速滴流长期占用并发名额。
	upstreamCtx := c.Request.Context()
	if !req.Stream {
		var cancel context.CancelFunc
		upstreamCtx, cancel = context.WithTimeout(upstreamCtx, nonStreamTimeout)
		defer cancel()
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
			h.Log.Error("decrypt channel key failed", "err", err, "channel", channel.ID)
			exclude[channel.ID] = true
			continue
		}
		prep, err := prepareChatUpstream(channel, key, upstreamModel, downstreamBody, req.Stream, maxTokens)
		if err != nil {
			h.Log.Warn("build upstream request failed", "err", err, "channel", channel.ID, "type", channel.Type)
			exclude[channel.ID] = true
			continue
		}

		start := time.Now()
		resp, err := h.doUpstream(upstreamCtx, prep, req.Stream, requestID)
		if err != nil {
			h.Log.Warn("upstream request failed", "err", err, "channel", channel.ID, "attempt", attempt)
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
			result := h.streamResponse(c, resp, *hold, channel.ID, channel.Type, "openai", req.Model, pricing, promptEstimate, start)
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

		var usage Usage
		var content string
		normalized, parsedUsage, parsedContent, convErr := normalizeChatResponse(channel.Type, respBody, req.Model)
		if convErr != nil {
			latency := int(time.Since(start).Milliseconds())
			h.failRequest(c, *hold, channel.ID, req.Model, "上游响应解析失败", latency)
			apperr.Abort(c, apperr.E(502, apperr.CodeUpstreamError, "上游响应格式不受支持"))
			return
		}
		respBody, usage, content = normalized, parsedUsage, parsedContent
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
		costQuota := h.S.CostForTokens(pricing, promptTokens, completionTokens)
		latency := int(time.Since(start).Milliseconds())

		settleCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		charged, finalRemaining, settleErr := h.S.Settle(settleCtx, service.SettleInput{
			Hold: *hold, ActualQuota: actual, CostQuota: costQuota, Pricing: pricing, Plan: planScope,
			PromptTokens: promptTokens, CompletionTokens: completionTokens,
			ChannelID: channel.ID, ModelName: req.Model, RequestID: requestID,
			IP: c.ClientIP(), LatencyMs: latency,
			Content: service.PricingSnapshot(pricing) + "；usage_source=" + usageSource,
		})
		cancel()
		if settleErr != nil {
			if quota, ok := h.settleUncertain(requestID); ok {
				h.Log.Warn("settle reported error but log exists; skip refund",
					"request_id", requestID, "err", settleErr, "quota", quota)
				chargedQuota = quota
				requestStatus = "ok"
				c.Data(http.StatusOK, "application/json; charset=utf-8", respBody)
				return
			}
			h.Log.Error("settle failed", "err", settleErr, "request_id", requestID)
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
	promptTokens := 0
	var chargedQuota int64
	metricModel := "unknown"
	defer func() {
		metrics.ObserveRequest("embeddings", metricModel, metrics.ChannelTypeLabel(channelType), requestStatus, time.Since(requestStarted))
		metrics.AddTokens("embeddings", metricModel, promptTokens, 0)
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
		if !supportsEmbeddings(channel.Type) {
			exclude[channel.ID] = true
			continue
		}
		channelType = channel.Type
		key, err := h.S.DecryptChannelKey(channel)
		if err != nil {
			exclude[channel.ID] = true
			continue
		}
		prep, err := prepareEmbeddingUpstream(channel, key, upstreamModel, payload)
		if err != nil {
			exclude[channel.ID] = true
			continue
		}
		start := time.Now()
		resp, err := h.doUpstream(c.Request.Context(), prep, false, requestID)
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
			errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 4*1024))
			_ = resp.Body.Close()
			h.logUpstreamRejection(channel.ID, resp.StatusCode, errBody)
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
		promptTokens = usage.PromptTokens
		if promptTokens <= 0 {
			promptTokens = promptEstimate
		}
		actual := h.S.QuotaForTokens(pricing, promptTokens, 0)
		costQuota := h.S.CostForTokens(pricing, promptTokens, 0)
		latency := int(time.Since(start).Milliseconds())

		if updated := rewriteModel(respBody, req.Model); updated != nil {
			respBody = updated
		}
		settleCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		charged, finalRemaining, settleErr := h.S.Settle(settleCtx, service.SettleInput{
			Hold: *hold, ActualQuota: actual, CostQuota: costQuota, Pricing: pricing,
			PromptTokens: promptTokens, ChannelID: channel.ID,
			ModelName: req.Model, RequestID: requestID, IP: c.ClientIP(),
			LatencyMs: latency, Content: service.PricingSnapshot(pricing),
		})
		cancel()
		if settleErr != nil {
			if quota, ok := h.settleUncertain(requestID); ok {
				h.Log.Warn("settle (embeddings) reported error but log exists; skip refund",
					"request_id", requestID, "err", settleErr, "quota", quota)
				chargedQuota = quota
				requestStatus = "ok"
				c.Data(http.StatusOK, "application/json; charset=utf-8", respBody)
				return
			}
			h.Log.Error("settle embeddings failed", "err", settleErr, "request_id", requestID)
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

// TideModels 是 Tide Plan 端点的模型列表：只暴露套餐模型。
func (h *Handler) TideModels(c *gin.Context) {
	user := authctx.MustUser(c)
	name := h.S.Cfg.PlanModel
	if !h.S.IsPlanModel(name) {
		apperr.Abort(c, apperr.E(404, apperr.CodeModelNotAvailable, "当前没有可用的套餐模型"))
		return
	}
	if self, err := h.S.Self(c.Request.Context(), user.ID); err == nil {
		c.Header("X-Yuki-Quota-Remaining", fmt.Sprintf("%d", self.Quota))
	}
	c.JSON(http.StatusOK, gin.H{
		"object": "list",
		"data": []gin.H{{
			"id": name, "object": "model", "created": time.Now().Unix(), "owned_by": "yuki",
		}},
	})
}

// ── 内部辅助 ─────────────────────────────────────────────

func supportedChannel(t int) bool {
	return supportsChat(t)
}

func (h *Handler) doUpstream(ctx context.Context, prep *upstreamRequest, stream bool, requestID string) (*http.Response, error) {
	if prep == nil || strings.TrimSpace(prep.URL) == "" {
		return nil, errors.New("empty upstream url")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, prep.URL, bytes.NewReader(prep.Body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "Yuki/0.1")
	for key, value := range prep.Headers {
		req.Header.Set(key, value)
	}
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

type streamResult struct {
	Status           string
	PromptTokens     int
	CompletionTokens int
	Quota            int64
}

func (h *Handler) streamResponse(
	c *gin.Context,
	resp *http.Response,
	hold store.Hold,
	channelID uint64,
	channelType int,
	protocol string,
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

	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 64*1024), maxSSELineBytes)
	translator := newStreamTranslator(channelType, downstreamModel)
	streamErr := ""
	wroteAny := false

	writeChunk := func(chunk []byte) {
		if len(chunk) == 0 {
			return
		}
		if !wroteAny {
			metrics.ObserveTTFT(protocol, time.Since(start))
		}
		_, _ = c.Writer.WriteString("data: " + string(chunk) + "\n\n")
		flusher.Flush()
		wroteAny = true
	}

	lastRenew := time.Now()
loop:
	for scanner.Scan() {
		// 长流式请求定期续期 hold，避免被 2 分钟巡检当成“已放弃”而回冲。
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
		trimmed := strings.TrimRight(scanner.Text(), "\r\n")
		if strings.HasPrefix(trimmed, "data:") {
			payload := strings.TrimSpace(strings.TrimPrefix(trimmed, "data:"))
			if payload != "" {
				chunks, terminal := translator.Translate([]byte(payload))
				for _, chunk := range chunks {
					writeChunk(chunk)
				}
				if terminal {
					break loop
				}
			}
		} else if strings.HasPrefix(trimmed, ":") {
			_, _ = c.Writer.WriteString(trimmed + "\n")
			flusher.Flush()
		}
	}
	if err := scanner.Err(); err != nil {
		streamErr = err.Error()
	}
	latency := int(time.Since(start).Milliseconds())

	// 上游返回 200 后在给出任何增量前就断流：按失败处理并全额回冲，
	// 不能向下游发 [DONE] 伪装成功（否则用户会按 prompt 估算被扣费）。
	if !wroteAny && streamErr != "" {
		h.failRequest(c, hold, channelID, downstreamModel, "流式上游中断："+streamErr, latency)
		return streamResult{Status: "error"}
	}

	for _, chunk := range translator.Final() {
		writeChunk(chunk)
	}
	_, _ = c.Writer.WriteString("data: [DONE]\n\n")
	flusher.Flush()

	usage := translator.Usage()
	promptTokens := usage.PromptTokens
	if promptTokens <= 0 {
		promptTokens = promptEstimate
	}
	completionTokens := usage.CompletionTokens
	usageSource := "upstream"
	if completionTokens <= 0 {
		completionTokens = estimateTextTokens(translator.Content())
		usageSource = "estimated"
	}

	settleCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	if clientGone(c) {
		// 客户端断开：按已产生的用量结算，避免继续向上游拉流。
		streamErr = "客户端断开"
	}
	actual := h.S.QuotaForTokens(pricing, promptTokens, completionTokens)
	costQuota := h.S.CostForTokens(pricing, promptTokens, completionTokens)
	charged, _, settleErr := h.S.Settle(settleCtx, service.SettleInput{
		Hold: hold, ActualQuota: actual, CostQuota: costQuota, Pricing: pricing,
		Plan:         c.GetBool(middleware.PlanScopeKey),
		PromptTokens: promptTokens, CompletionTokens: completionTokens,
		ChannelID: channelID, ModelName: downstreamModel, RequestID: requestID,
		IP: c.ClientIP(), LatencyMs: latency,
		Content: service.PricingSnapshot(pricing) + "；usage_source=" + usageSource,
	})
	if settleErr != nil {
		if quota, ok := h.settleUncertain(requestID); ok {
			h.Log.Warn("settle (stream) reported error but log exists; skip refund",
				"request_id", requestID, "err", settleErr, "quota", quota)
			return streamResult{
				Status: "ok", PromptTokens: promptTokens,
				CompletionTokens: completionTokens, Quota: quota,
			}
		}
		h.Log.Error("settle stream failed", "err", settleErr, "request_id", requestID)
		h.failRequest(c, hold, channelID, downstreamModel, "结算失败", latency)
		return streamResult{Status: "error", PromptTokens: promptTokens, CompletionTokens: completionTokens}
	}
	if streamErr != "" {
		h.Log.Warn("stream ended abnormally", "request_id", requestID, "err", streamErr)
	}
	return streamResult{
		Status: "ok", PromptTokens: promptTokens,
		CompletionTokens: completionTokens, Quota: charged,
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

// checkModelStatus 拦截暂停服务/已下架的模型：暂停返回 503，下架返回 404。
func checkModelStatus(p *model.ModelPricing) *apperr.Error {
	switch p.Status {
	case model.ModelStatusDelisted:
		return apperr.E(404, apperr.CodeModelNotAvailable, "模型不存在或已下线")
	case model.ModelStatusSuspended:
		return apperr.E(503, apperr.CodeModelMaintenance, "模型维护中，请稍后再试")
	}
	return nil
}

// logUpstreamRejection 记录上游 4xx/5xx 的响应体摘要，便于判断是上游故障还是请求参数问题。
func (h *Handler) logUpstreamRejection(channelID uint64, status int, body []byte) {
	text := strings.TrimSpace(string(body))
	if len(text) > 512 {
		text = text[:512] + "…"
	}
	h.Log.Warn("upstream rejected", "channel", channelID, "status", status, "body", text)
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

// promptOverheadTokens 覆盖上游 chat 模板、system 前缀等无法从消息体内估算的固定开销。
// 预扣只需要是真实用量的上界（多扣部分结算时全额退还），低估会导致按上界结算而少扣。
const promptOverheadTokens = 128

// promptUpperBound 在消息内容估算上增加模板开销与 tools 定义余量。
func promptUpperBound(base int, body map[string]any) int {
	total := base + promptOverheadTokens
	if tools, ok := body["tools"]; ok {
		if raw, err := json.Marshal(tools); err == nil {
			total += len(raw) / 3
		}
	}
	return total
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
				m, ok := part.(map[string]any)
				if !ok {
					continue
				}
				if text, ok := m["text"].(string); ok {
					total += estimateTextTokens(text)
					continue
				}
				// 图片/文件/音频按固定上界计，避免 base64 内容被当成 0 token。
				switch m["type"] {
				case "image_url", "input_image", "image", "file", "input_file", "input_audio":
					total += imagePromptTokens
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
