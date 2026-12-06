package service

import (
	"context"
	"errors"
	"math"
	"time"

	"gorm.io/gorm"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/model"
)

// PlanStatus 是 Tide Plan 每日免费额度的对外状态（按 UTC 自然日重置）。
type PlanStatus struct {
	ModelName       string    `json:"modelName"`
	DailyTokens     int64     `json:"dailyTokens"`
	UsedTokens      int64     `json:"usedTokens"`
	RemainingTokens int64     `json:"remainingTokens"`
	ResetAt         time.Time `json:"resetAt"`
}

// IsPlanModel 判断该模型是否在 Tide Plan 免费额度范围内。
func (s *Service) IsPlanModel(modelName string) bool {
	return s.Cfg.PlanModel != "" && s.Cfg.PlanDailyTokens > 0 && modelName == s.Cfg.PlanModel
}

// planDay 返回 UTC 自然日的零点，免费额度按这个边界重置。
func planDay(now time.Time) time.Time {
	utc := now.UTC()
	return time.Date(utc.Year(), utc.Month(), utc.Day(), 0, 0, 0, 0, time.UTC)
}

// PlanStatus 返回今天的免费额度用量；没有记录时视为 0 已用。
func (s *Service) PlanStatus(ctx context.Context, userID uint64) (*PlanStatus, error) {
	if s.Cfg.PlanModel == "" || s.Cfg.PlanDailyTokens <= 0 {
		return nil, apperr.NotFound("当前没有可用的套餐额度")
	}
	day := planDay(time.Now())
	var row model.PlanDailyUsage
	err := s.DB.WithContext(ctx).
		Where("user_id = ? AND day = ? AND model_name = ?", userID, day, s.Cfg.PlanModel).
		First(&row).Error
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, apperr.Internal(err)
	}
	used := row.TokensUsed
	remaining := s.Cfg.PlanDailyTokens - used
	if remaining < 0 {
		remaining = 0
	}
	return &PlanStatus{
		ModelName:       s.Cfg.PlanModel,
		DailyTokens:     s.Cfg.PlanDailyTokens,
		UsedTokens:      used,
		RemainingTokens: remaining,
		ResetAt:         day.Add(24 * time.Hour),
	}, nil
}

// consumePlanTokens 在结算事务内累加当日用量，并返回本次可抵扣的免费 token 数。
func (s *Service) consumePlanTokens(tx *gorm.DB, userID uint64, modelName string, tokens int) (int64, error) {
	if tokens <= 0 {
		return 0, nil
	}
	day := planDay(time.Now())
	var used int64
	row := tx.Raw(
		`INSERT INTO plan_daily_usages (user_id, day, model_name, tokens_used, tokens_limit, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, now(), now())
		 ON CONFLICT (user_id, day, model_name)
		 DO UPDATE SET tokens_used = plan_daily_usages.tokens_used + EXCLUDED.tokens_used, updated_at = now()
		 RETURNING tokens_used`,
		userID, day, modelName, tokens, s.Cfg.PlanDailyTokens,
	).Row()
	if err := row.Scan(&used); err != nil {
		return 0, err
	}
	before := used - int64(tokens)
	free := s.Cfg.PlanDailyTokens - before
	if free < 0 {
		free = 0
	}
	if free > int64(tokens) {
		free = int64(tokens)
	}
	return free, nil
}

// planCharge 计算扣除免费额度后应扣的 quota：按可计费 token 占比折算。
func (s *Service) planCharge(p *model.ModelPricing, promptTokens, completionTokens int, freeTokens int64) int64 {
	total := promptTokens + completionTokens
	if total <= 0 || freeTokens >= int64(total) {
		return 0
	}
	if p.QuotaPerCall > 0 {
		return p.QuotaPerCall
	}
	ratio := float64(int64(total)-freeTokens) / float64(total)
	prompt := int(math.Round(float64(promptTokens) * ratio))
	completion := int(math.Round(float64(completionTokens) * ratio))
	return s.QuotaForTokens(p, prompt, completion)
}
