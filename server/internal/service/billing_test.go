package service

import (
	"testing"

	"yuki-platform/internal/config"
	"yuki-platform/internal/model"
)

func TestQuotaForTokens(t *testing.T) {
	s := &Service{}
	pricing := &model.ModelPricing{ModelName: "gpt-4o", ModelRatio: 1.25, CompletionRatio: 4}

	cases := []struct {
		prompt, completion int
		want               int64
	}{
		{0, 0, 1},
		{12, 6, 45}, // 12*1.25 + 6*1.25*4 = 15 + 30
		{1000, 0, 1250},
		{0, 1000, 5000},
	}
	for _, tc := range cases {
		if got := s.QuotaForTokens(pricing, tc.prompt, tc.completion); got != tc.want {
			t.Fatalf("quota(%d,%d)=%d want %d", tc.prompt, tc.completion, got, tc.want)
		}
	}
}

func TestQuotaPerCall(t *testing.T) {
	s := &Service{}
	pricing := &model.ModelPricing{QuotaPerCall: 500, ModelRatio: 1, CompletionRatio: 1}
	if got := s.QuotaForTokens(pricing, 100, 100); got != 500 {
		t.Fatalf("quota per call = %d", got)
	}
	if got := s.EstimateQuota(pricing, 10, 10); got != 500 {
		t.Fatalf("estimate per call = %d", got)
	}
}

func TestEstimateQuotaUsesDefaultMaxTokens(t *testing.T) {
	s := &Service{Cfg: &config.Config{DefaultMaxTokens: 1000}}
	pricing := &model.ModelPricing{ModelRatio: 1, CompletionRatio: 1}
	if got := s.EstimateQuota(pricing, 100, 0); got != 1100 {
		t.Fatalf("estimate = %d", got)
	}
}

func TestPricingSnapshot(t *testing.T) {
	if got := PricingSnapshot(nil); got != "" {
		t.Fatalf("nil snapshot = %q", got)
	}
	p := &model.ModelPricing{ModelRatio: 1.25, CompletionRatio: 4}
	if got := PricingSnapshot(p); got == "" {
		t.Fatal("snapshot should not be empty")
	}
}
