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

func TestCostForTokens(t *testing.T) {
	s := &Service{}

	// 成本未配置 → nil（未知），不能当成 0。
	unknown := &model.ModelPricing{ModelRatio: 1, CompletionRatio: 1}
	if got := s.CostForTokens(unknown, 100, 100); got != nil {
		t.Fatalf("unconfigured cost = %v, want nil", *got)
	}

	// 上游免费：成本 0 但仍是“已知”。
	free, completionFree := 0.0, 1.0
	freePricing := &model.ModelPricing{CostModelRatio: &free, CostCompletionRatio: &completionFree}
	if got := s.CostForTokens(freePricing, 1000, 1000); got == nil || *got != 0 {
		t.Fatalf("free upstream cost = %v, want 0", got)
	}

	// 输入 0.02 USD/M、输出 0.08 USD/M → 倍率 0.01 / 4。
	ratio, completionRatio := 0.01, 4.0
	paid := &model.ModelPricing{CostModelRatio: &ratio, CostCompletionRatio: &completionRatio}
	// 1M 输入 + 500K 输出 = 0.01*1e6 + 0.01*4*5e5 = 10000 + 20000 = 30000 quota
	if got := s.CostForTokens(paid, 1_000_000, 500_000); got == nil || *got != 30000 {
		t.Fatalf("paid upstream cost = %v, want 30000", got)
	}
}
