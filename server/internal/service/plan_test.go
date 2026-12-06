package service

import (
	"testing"
	"time"

	"yuki-platform/internal/model"
)

func TestPlanDayIsUTCMidnight(t *testing.T) {
	local := time.Date(2026, 12, 7, 23, 30, 0, 0, time.FixedZone("CST", 8*3600))
	day := planDay(local)
	if day.Hour() != 0 || day.Minute() != 0 || day.Location() != time.UTC {
		t.Fatalf("planDay = %v, want UTC midnight", day)
	}
	if day.Day() != 7 {
		t.Fatalf("planDay day = %d, want 7", day.Day())
	}
}

func TestPlanCharge(t *testing.T) {
	s := &Service{}
	p := &model.ModelPricing{ModelName: "Qwen3.8 27B", ModelRatio: 0.1736, CompletionRatio: 4}
	full := s.QuotaForTokens(p, 120, 30) // 120*0.1736 + 30*0.6944 = 41.66 → 42

	cases := []struct {
		name       string
		prompt     int
		completion int
		free       int64
		want       int64
	}{
		{"额度覆盖整次请求", 120, 30, 150, 0},
		{"额度超出请求量", 120, 30, 500, 0},
		{"没有免费额度", 120, 30, 0, full},
		{"一半免费", 120, 30, 75, 21},
		{"零用量", 0, 0, 0, 0},
	}
	for _, tc := range cases {
		if got := s.planCharge(p, tc.prompt, tc.completion, tc.free); got != tc.want {
			t.Errorf("%s: planCharge = %d, want %d", tc.name, got, tc.want)
		}
	}
}

func TestPlanChargePerCall(t *testing.T) {
	s := &Service{}
	p := &model.ModelPricing{ModelName: "flat", QuotaPerCall: 100}
	if got := s.planCharge(p, 10, 10, 10); got != 100 {
		t.Errorf("partial free per-call = %d, want 100", got)
	}
	if got := s.planCharge(p, 10, 10, 20); got != 0 {
		t.Errorf("fully covered per-call = %d, want 0", got)
	}
}

func TestQuotaForTokensClampsOverflow(t *testing.T) {
	s := &Service{}
	p := &model.ModelPricing{ModelRatio: 2, CompletionRatio: 100}
	got := s.QuotaForTokens(p, 0, int(^uint(0)>>1))
	if got <= 0 {
		t.Fatalf("QuotaForTokens overflowed to %d, want positive clamp", got)
	}
}
