package service

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"time"

	"gorm.io/gorm"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/model"
	"yuki-platform/internal/store"
)

// SettleInput 是一次成功请求的结算数据。
type SettleInput struct {
	Hold             store.Hold
	ActualQuota      int64
	CostQuota        *int64
	PromptTokens     int
	CompletionTokens int
	ChannelID        uint64
	ModelName        string
	RequestID        string
	IP               string
	LatencyMs        int
	Content          string
	// Pricing 用于 Tide Plan 免费额度折算；为空或 Plan=false 时按 ActualQuota 原值结算。
	Pricing *model.ModelPricing
	// Plan 表示请求来自 /tide/v1 端点，只有该端点才抵扣每日免费额度。
	Plan bool
}

// FailInput 是一次失败请求的回冲数据。
type FailInput struct {
	Hold      store.Hold
	ChannelID uint64
	ModelName string
	RequestID string
	IP        string
	LatencyMs int
	Content   string
}

// Pricing 读取模型计价（30s 进程内缓存）。
func (s *Service) Pricing(ctx context.Context, modelName string) (*model.ModelPricing, error) {
	s.pricingMu.RLock()
	cached, ok := s.pricingCache[modelName]
	fresh := time.Since(s.pricingAt) < 30*time.Second
	s.pricingMu.RUnlock()
	if fresh {
		if ok {
			return &cached, nil
		}
		// 未知模型在缓存有效期内直接拒绝：否则每个非法模型名都会触发一次
		// 全表重建（回源 DB），高频请求可同时打爆内存和数据库。
		return nil, apperr.E(404, apperr.CodeModelNotAvailable, "模型不存在或已下线")
	}

	var rows []model.ModelPricing
	if err := s.DB.WithContext(ctx).Where("enabled = true").Find(&rows).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	next := make(map[string]model.ModelPricing, len(rows))
	for _, row := range rows {
		next[row.ModelName] = row
	}
	s.pricingMu.Lock()
	s.pricingCache = next
	s.pricingAt = time.Now()
	s.pricingMu.Unlock()

	if p, ok := next[modelName]; ok {
		return &p, nil
	}
	return nil, apperr.E(404, apperr.CodeModelNotAvailable, "模型不存在或已下线")
}

// InvalidatePricing 在管理员改价后主动失效缓存。
func (s *Service) InvalidatePricing() {
	s.pricingMu.Lock()
	s.pricingAt = time.Time{}
	s.pricingMu.Unlock()
}

// QuotaForTokens 按倍率计算 quota，向上取整且至少为 1。
func (s *Service) QuotaForTokens(p *model.ModelPricing, promptTokens, completionTokens int) int64 {
	if p.QuotaPerCall > 0 {
		return p.QuotaPerCall
	}
	if promptTokens < 0 {
		promptTokens = 0
	}
	if completionTokens < 0 {
		completionTokens = 0
	}
	value := float64(promptTokens)*p.ModelRatio +
		float64(completionTokens)*p.ModelRatio*p.CompletionRatio
	if value < 1 {
		return 1
	}
	if value > float64(math.MaxInt64) {
		return math.MaxInt64
	}
	return int64(math.Ceil(value))
}

// CostForTokens 计算上游成本（quota 单位）。成本计价未配置时返回 nil，
// 表示“成本未知”，不能当成 0 处理，否则毛利会被高估。
func (s *Service) CostForTokens(p *model.ModelPricing, promptTokens, completionTokens int) *int64 {
	if p == nil || p.CostModelRatio == nil {
		return nil
	}
	ratio := *p.CostModelRatio
	completionRatio := 1.0
	if p.CostCompletionRatio != nil {
		completionRatio = *p.CostCompletionRatio
	}
	if promptTokens < 0 {
		promptTokens = 0
	}
	if completionTokens < 0 {
		completionTokens = 0
	}
	value := float64(promptTokens)*ratio +
		float64(completionTokens)*ratio*completionRatio
	cost := int64(math.Round(value))
	if cost < 0 {
		cost = 0
	}
	return &cost
}

// EstimateQuota 计算预扣上界：prompt 估算 + max_tokens。
func (s *Service) EstimateQuota(p *model.ModelPricing, promptTokens, maxTokens int) int64 {
	if p.QuotaPerCall > 0 {
		return p.QuotaPerCall
	}
	if maxTokens <= 0 {
		maxTokens = s.Cfg.DefaultMaxTokens
	}
	return s.QuotaForTokens(p, promptTokens, maxTokens)
}

// QuotaPrecheck 用 Redis 快照做快速预检；不足时回源 DB 再判一次。
func (s *Service) QuotaPrecheck(ctx context.Context, userID uint64, estimate int64) error {
	if cached, ok := s.Store.GetQuotaSnapshot(ctx, userID); ok {
		if cached >= estimate {
			return nil
		}
	}
	var quota int64
	if err := s.DB.WithContext(ctx).Model(&model.User{}).Where("id = ? AND status = 1", userID).Pluck("quota", &quota).Error; err != nil {
		return apperr.Internal(err)
	}
	s.Store.SetQuotaSnapshot(ctx, userID, quota)
	if quota < estimate {
		return apperr.Quota("余额不足，请充值后再试")
	}
	return nil
}

// PreDeduct 原子预扣用户额度与密钥限额，并写入 Redis hold。
func (s *Service) PreDeduct(ctx context.Context, userID, tokenID uint64, estimate int64, requestID string) (*store.Hold, int64, error) {
	if estimate < 1 {
		estimate = 1
	}
	now := time.Now().UTC()
	hold := store.Hold{
		RequestID: requestID,
		UserID:    userID,
		TokenID:   tokenID,
		Estimate:  estimate,
		CreatedAt: now.Unix(),
		ExpiresAt: now.Add(store.HoldTTL).Unix(),
	}
	if err := s.Store.SaveHold(ctx, hold); err != nil {
		return nil, 0, apperr.Wrap(err, 503, apperr.CodeInternal, "预扣锁写入失败，请稍后重试")
	}

	var remaining int64
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		row := tx.Raw(
			`UPDATE users SET quota = quota - ?, updated_at = now()
			 WHERE id = ? AND status = 1 AND quota >= ?
			 RETURNING quota`,
			estimate, userID, estimate,
		).Row()
		if err := row.Scan(&remaining); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return apperr.Quota("余额不足，请充值后再试")
			}
			return err
		}

		var token model.Token
		if err := tx.Select("id", "user_id", "unlimited_quota").First(&token, tokenID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return apperr.E(401, apperr.CodeInvalidAPIKey, "API Key 无效")
			}
			return err
		}
		if token.UserID != userID {
			return apperr.E(401, apperr.CodeInvalidAPIKey, "API Key 无效")
		}
		if !token.UnlimitedQuota {
			res := tx.Exec(
				`UPDATE tokens SET remain_quota = remain_quota - ?, updated_at = now()
				 WHERE id = ? AND unlimited_quota = false AND remain_quota >= ?`,
				estimate, tokenID, estimate,
			)
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected == 0 {
				return apperr.Quota("该 API Key 的额度不足")
			}
		}
		return nil
	})

	if err != nil {
		s.Store.DeleteHold(ctx, requestID)
		return nil, 0, err
	}
	s.Store.SetQuotaSnapshot(ctx, userID, remaining)
	return &hold, remaining, nil
}

// RenewHold 续期一个在途请求的预扣：刷新 key TTL 与过期 score。
// 长流式请求每几分钟调用一次，避免被 2 分钟巡检误判为“已放弃”。
func (s *Service) RenewHold(ctx context.Context, hold store.Hold) (store.Hold, error) {
	hold.ExpiresAt = time.Now().UTC().Add(store.HoldTTL).Unix()
	if err := s.Store.SaveHold(ctx, hold); err != nil {
		return hold, err
	}
	return hold, nil
}

// SettledCharge 查询某请求是否已有消费流水（结算可能已提交但返回了错误）。
// 用于避免“提交成功 + 超时报错”时二次回冲。
func (s *Service) SettledCharge(ctx context.Context, requestID string) (int64, bool) {
	if requestID == "" {
		return 0, false
	}
	var row model.Log
	err := s.DB.WithContext(ctx).
		Where("request_id = ? AND type = ?", requestID, model.LogTypeConsume).
		Order("id DESC").First(&row).Error
	if err != nil {
		return 0, false
	}
	return row.Quota, true
}

// Settle 结算：退还差额、累计已用额度、写消费流水。
// Tide Plan 模型会先抵扣当天免费额度，只对超出部分计费。
// 为了不出现超扣，实际消费以预扣额为上限（estimate 已包含 max_tokens 上界）。
func (s *Service) Settle(ctx context.Context, in SettleInput) (charged, remaining int64, err error) {
	charged = in.ActualQuota
	if charged < 0 {
		charged = 0
	}
	if charged > in.Hold.Estimate {
		charged = in.Hold.Estimate
		if in.Hold.Estimate > 0 {
			in.Content = appendNote(in.Content, "实际用量超过预扣上界，按上界结算")
		}
	}

	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if in.Plan && in.Pricing != nil && s.IsPlanModel(in.ModelName) {
			free, freeErr := s.consumePlanTokens(tx, in.Hold.UserID, in.ModelName, in.PromptTokens+in.CompletionTokens)
			if freeErr != nil {
				return freeErr
			}
			charged = s.planCharge(in.Pricing, in.PromptTokens, in.CompletionTokens, free)
			if charged > in.Hold.Estimate {
				charged = in.Hold.Estimate
			}
			if free > 0 {
				in.Content = appendNote(in.Content, fmt.Sprintf("每日免费额度抵扣 %d tokens", free))
			}
		}
		refund := in.Hold.Estimate - charged

		if err := tx.Exec(
			`UPDATE users SET quota = quota + ?, used_quota = used_quota + ?,
			 request_count = request_count + 1, updated_at = now()
			 WHERE id = ?`,
			refund, charged, in.Hold.UserID,
		).Error; err != nil {
			return err
		}
		if err := tx.Exec(
			`UPDATE tokens SET remain_quota = remain_quota + ?, used_quota = used_quota + ?,
			 updated_at = now()
			 WHERE id = ? AND unlimited_quota = false`,
			refund, charged, in.Hold.TokenID,
		).Error; err != nil {
			return err
		}
		log := model.Log{
			Type:             model.LogTypeConsume,
			UserID:           in.Hold.UserID,
			TokenID:          in.Hold.TokenID,
			ChannelID:        in.ChannelID,
			ModelName:        in.ModelName,
			PromptTokens:     in.PromptTokens,
			CompletionTokens: in.CompletionTokens,
			Quota:            charged,
			CostQuota:        in.CostQuota,
			Content:          in.Content,
			RequestID:        in.RequestID,
			IP:               in.IP,
			Status:           model.LogStatusSuccess,
			LatencyMs:        in.LatencyMs,
			CreatedAt:        time.Now().UTC(),
		}
		return tx.Create(&log).Error
	})
	if err != nil {
		return 0, 0, apperr.Internal(err)
	}

	s.Store.DeleteHold(ctx, in.Hold.RequestID)
	remaining = s.currentQuota(ctx, in.Hold.UserID)
	s.Store.SetQuotaSnapshot(ctx, in.Hold.UserID, remaining)
	return charged, remaining, nil
}

// Fail 在未产生有效用量时全额回冲，并记录一条失败流水（quota=0）。
func (s *Service) Fail(ctx context.Context, in FailInput) error {
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec(
			`UPDATE users SET quota = quota + ?, updated_at = now() WHERE id = ?`,
			in.Hold.Estimate, in.Hold.UserID,
		).Error; err != nil {
			return err
		}
		if err := tx.Exec(
			`UPDATE tokens SET remain_quota = remain_quota + ?, updated_at = now()
			 WHERE id = ? AND unlimited_quota = false`,
			in.Hold.Estimate, in.Hold.TokenID,
		).Error; err != nil {
			return err
		}
		log := model.Log{
			Type:      model.LogTypeConsume,
			UserID:    in.Hold.UserID,
			TokenID:   in.Hold.TokenID,
			ChannelID: in.ChannelID,
			ModelName: in.ModelName,
			Quota:     0,
			Content:   "上游请求失败，额度已全额回冲：" + in.Content,
			RequestID: in.RequestID,
			IP:        in.IP,
			Status:    model.LogStatusError,
			LatencyMs: in.LatencyMs,
			CreatedAt: time.Now().UTC(),
		}
		return tx.Create(&log).Error
	})
	if err != nil {
		return apperr.Internal(err)
	}
	s.Store.DeleteHold(ctx, in.Hold.RequestID)
	s.Store.InvalidateQuota(ctx, in.Hold.UserID)
	return nil
}

// RecoverHolds 启动时回冲已过期的预扣（进程崩溃兜底）。
func (s *Service) RecoverHolds(ctx context.Context) {
	ids, err := s.Store.ExpiredHolds(ctx, time.Now().Unix())
	if err != nil {
		s.Log.Error("scan expired holds failed", "err", err)
		return
	}
	for _, requestID := range ids {
		hold, ok := s.Store.GetHold(ctx, requestID)
		if !ok {
			s.Store.DeleteHold(ctx, requestID)
			continue
		}
		var count int64
		_ = s.DB.WithContext(ctx).Model(&model.Log{}).
			Where("request_id = ? AND type = ?", requestID, model.LogTypeConsume).
			Count(&count).Error
		if count == 0 {
			if err := s.refund(ctx, *hold); err != nil {
				s.Log.Error("refund expired hold failed", "err", err, "request_id", requestID)
				continue
			}
			s.Log.Warn("expired hold refunded", "request_id", requestID, "quota", hold.Estimate)
		}
		s.Store.DeleteHold(ctx, requestID)
	}
}

func (s *Service) refund(ctx context.Context, hold store.Hold) error {
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Exec(
			`UPDATE users SET quota = quota + ?, updated_at = now() WHERE id = ?`,
			hold.Estimate, hold.UserID,
		).Error; err != nil {
			return err
		}
		return tx.Exec(
			`UPDATE tokens SET remain_quota = remain_quota + ?, updated_at = now()
			 WHERE id = ? AND unlimited_quota = false`,
			hold.Estimate, hold.TokenID,
		).Error
	})
	if err != nil {
		return err
	}
	s.Store.InvalidateQuota(ctx, hold.UserID)
	return nil
}

func (s *Service) currentQuota(ctx context.Context, userID uint64) int64 {
	var quota int64
	_ = s.DB.WithContext(ctx).Model(&model.User{}).Where("id = ?", userID).Pluck("quota", &quota).Error
	return quota
}

// Balance 返回用户当前余额（quota），用于响应头等只读场景。
func (s *Service) Balance(ctx context.Context, userID uint64) int64 {
	return s.currentQuota(ctx, userID)
}

// appendNote 把一段结算说明追加到流水内容里。
func appendNote(content, note string) string {
	if content == "" {
		return note
	}
	return content + "；" + note
}

// PricingSnapshot 生成可写入流水的计价快照文本。
func PricingSnapshot(p *model.ModelPricing) string {
	if p == nil {
		return ""
	}
	if p.QuotaPerCall > 0 {
		return fmt.Sprintf("按次计费 %d quota", p.QuotaPerCall)
	}
	return fmt.Sprintf("模型倍率 %.4f，补全倍率 %.4f", p.ModelRatio, p.CompletionRatio)
}
