package metrics

import (
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestHandlerExposesMetrics(t *testing.T) {
	ObserveRequest("openai", "gpt-4o", "openai", "ok", 250*time.Millisecond)
	AddTokens("openai", "gpt-4o", 10, 5)
	AddQuota("gpt-4o", 1234)
	IncUpstreamError(3, "connect")
	StreamStarted()
	ObserveTTFT("openai", 120*time.Millisecond)
	StreamFinished()

	req := httptest.NewRequest("GET", "/metrics", nil)
	rec := httptest.NewRecorder()
	Handler().ServeHTTP(rec, req)
	if rec.Code != 200 {
		t.Fatalf("status=%d", rec.Code)
	}
	body := rec.Body.String()
	for _, want := range []string{
		"yuki_relay_requests_total",
		"yuki_relay_duration_seconds",
		"yuki_relay_tokens_total",
		"yuki_relay_upstream_errors_total",
		"yuki_relay_active_streams",
		"yuki_relay_ttft_seconds",
		"yuki_quota_charged_total",
	} {
		if !strings.Contains(body, want) {
			t.Fatalf("missing metric %s", want)
		}
	}
}
