// Package metrics 暴露 Prometheus 指标。默认注册表 + 独立回环端口，避免业务端口泄露。
package metrics

import (
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promhttp"

	"yuki-platform/internal/model"
)

const (
	// 模型标签的基数上限：模型名来自请求方，不设限会让指标内存无界增长。
	maxModelLabelLen = 64
	maxModelLabels   = 64
)

var (
	modelLabelsMu sync.Mutex
	modelLabels   = make(map[string]struct{}, maxModelLabels)
)

// modelLabel 把模型名收敛成有界的标签值：空值归为 unknown，
// 超长截断，超过基数上限后统一归为 other。
func modelLabel(name string) string {
	if name == "" {
		return "unknown"
	}
	if len(name) > maxModelLabelLen {
		name = name[:maxModelLabelLen]
	}
	modelLabelsMu.Lock()
	defer modelLabelsMu.Unlock()
	if _, ok := modelLabels[name]; ok {
		return name
	}
	if len(modelLabels) >= maxModelLabels {
		return "other"
	}
	modelLabels[name] = struct{}{}
	return name
}

var (
	relayRequests = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: "yuki", Subsystem: "relay", Name: "requests_total",
		Help: "Relay requests by downstream protocol, model, channel type and status.",
	}, []string{"protocol", "model", "channel_type", "status"})

	relayDuration = prometheus.NewHistogramVec(prometheus.HistogramOpts{
		Namespace: "yuki", Subsystem: "relay", Name: "duration_seconds",
		Help:    "End-to-end relay latency in seconds.",
		Buckets: []float64{0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60},
	}, []string{"protocol", "status"})

	relayTokens = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: "yuki", Subsystem: "relay", Name: "tokens_total",
		Help: "Billed tokens by direction and model.",
	}, []string{"protocol", "kind", "model"})

	upstreamErrors = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: "yuki", Subsystem: "relay", Name: "upstream_errors_total",
		Help: "Upstream failures by channel type and reason.",
	}, []string{"channel_type", "code"})

	activeStreams = prometheus.NewGauge(prometheus.GaugeOpts{
		Namespace: "yuki", Subsystem: "relay", Name: "active_streams",
		Help: "Number of in-flight SSE streams.",
	})

	ttft = prometheus.NewHistogramVec(prometheus.HistogramOpts{
		Namespace: "yuki", Subsystem: "relay", Name: "ttft_seconds",
		Help:    "Time to first streamed byte in seconds.",
		Buckets: []float64{0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30},
	}, []string{"protocol"})

	quotaCharged = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: "yuki", Subsystem: "quota", Name: "charged_total",
		Help: "Total quota charged (1 USD = QUOTA_PER_UNIT).",
	}, []string{"model"})
)

func init() {
	prometheus.MustRegister(
		relayRequests, relayDuration, relayTokens,
		upstreamErrors, activeStreams, ttft, quotaCharged,
	)
}

// Handler 返回 Prometheus 抓取端点。
func Handler() http.Handler {
	return promhttp.Handler()
}

// ChannelTypeLabel 把渠道类型整数转成稳定的指标标签值。
func ChannelTypeLabel(channelType int) string {
	switch channelType {
	case model.ChannelTypeOpenAI:
		return "openai"
	case model.ChannelTypeAzure:
		return "azure"
	case model.ChannelTypeClaude:
		return "claude"
	case model.ChannelTypeGemini:
		return "gemini"
	case model.ChannelTypeCustom:
		return "custom"
	default:
		return "unknown"
	}
}

// ObserveRequest 记录一次转发结果。
func ObserveRequest(protocol, modelName, channelType, status string, duration time.Duration) {
	relayRequests.WithLabelValues(protocol, modelLabel(modelName), channelType, status).Inc()
	relayDuration.WithLabelValues(protocol, status).Observe(duration.Seconds())
}

// AddTokens 记录实际计费 token。
func AddTokens(protocol, modelName string, prompt, completion int) {
	model := modelLabel(modelName)
	if prompt > 0 {
		relayTokens.WithLabelValues(protocol, "prompt", model).Add(float64(prompt))
	}
	if completion > 0 {
		relayTokens.WithLabelValues(protocol, "completion", model).Add(float64(completion))
	}
}

// IncUpstreamError 记录一次上游失败。
func IncUpstreamError(channelType int, code string) {
	upstreamErrors.WithLabelValues(ChannelTypeLabel(channelType), code).Inc()
}

// IncUpstreamErrorCode 用于已知状态码场景。
func IncUpstreamErrorCode(channelType int, status int) {
	IncUpstreamError(channelType, "http_"+strconv.Itoa(status))
}

// StreamStarted / StreamFinished 维护活跃 SSE 连接数。
func StreamStarted()  { activeStreams.Inc() }
func StreamFinished() { activeStreams.Dec() }

// ObserveTTFT 记录流式首字延迟。
func ObserveTTFT(protocol string, duration time.Duration) {
	ttft.WithLabelValues(protocol).Observe(duration.Seconds())
}

// AddQuota 记录结算额度。
func AddQuota(modelName string, quota int64) {
	if quota > 0 {
		quotaCharged.WithLabelValues(modelLabel(modelName)).Add(float64(quota))
	}
}
