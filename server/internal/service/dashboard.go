package service

import (
	"context"
	"time"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/model"
)

type UserDashboard struct {
	Balance       int64        `json:"balance"`
	TodaySpend    int64        `json:"todaySpend"`
	TodayRequests int64        `json:"todayRequests"`
	MonthRequests int64        `json:"monthRequests"`
	TotalTokens   int64        `json:"totalTokens"`
	SuccessRate   float64      `json:"successRate"`
	AvgLatencyMs  int64        `json:"avgLatencyMs"`
	Trend         []TrendPoint `json:"trend"`
	ModelShare    []ModelShare `json:"modelShare"`
	TokenShare    []TokenShare `json:"tokenShare"`
	RecentLogs    []model.Log  `json:"recentLogs"`
}

// TokenShare 是按 API Key（或 Playground）聚合的消费。
type TokenShare struct {
	TokenID  uint64 `json:"tokenId"`
	Name     string `json:"name"`
	Spend    int64  `json:"spend"`
	Requests int64  `json:"requests"`
}

// Dashboard 返回用户仪表盘聚合数据。
func (s *Service) Dashboard(ctx context.Context, userID uint64) (*UserDashboard, error) {
	user, err := s.Self(ctx, userID)
	if err != nil {
		return nil, err
	}
	now := time.Now().UTC()
	today := now.Truncate(24 * time.Hour)
	monthStart := time.Date(now.Year(), now.Month(), 1, 0, 0, 0, 0, time.UTC)
	trendFrom := today.AddDate(0, 0, -29)

	out := &UserDashboard{Balance: user.Quota}

	type dayRow struct {
		Spend    int64
		Requests int64
	}
	var todayRow dayRow
	if err := s.DB.WithContext(ctx).Raw(`
		SELECT COALESCE(SUM(CASE WHEN status = 1 THEN quota ELSE 0 END), 0)::bigint AS spend,
		       COUNT(*)::bigint AS requests
		FROM logs WHERE user_id = ? AND type = 2 AND created_at >= ?`, userID, today).
		Scan(&todayRow).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	out.TodaySpend = todayRow.Spend
	out.TodayRequests = todayRow.Requests

	if err := s.DB.WithContext(ctx).Model(&model.Log{}).
		Where("user_id = ? AND type = 2 AND created_at >= ?", userID, monthStart).
		Count(&out.MonthRequests).Error; err != nil {
		return nil, apperr.Internal(err)
	}

	type rateRow struct {
		Total   int64   `gorm:"column:total"`
		Success int64   `gorm:"column:success"`
		Latency float64 `gorm:"column:latency"`
	}
	var rate rateRow
	if err := s.DB.WithContext(ctx).Raw(`
		SELECT COUNT(*)::bigint AS total,
		       COUNT(*) FILTER (WHERE status = 1)::bigint AS success,
		       COALESCE(AVG(latency_ms) FILTER (WHERE status = 1), 0)::float8 AS latency
		FROM logs WHERE user_id = ? AND type = 2 AND created_at >= ?`,
		userID, trendFrom).Scan(&rate).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	if rate.Total > 0 {
		out.SuccessRate = float64(rate.Success) / float64(rate.Total) * 100
	}
	out.AvgLatencyMs = int64(rate.Latency)

	if out.Trend, err = s.dailyTrend(ctx, &userID, trendFrom, 30); err != nil {
		return nil, err
	}
	if out.ModelShare, err = s.modelShare(ctx, &userID, monthStart); err != nil {
		return nil, err
	}
	if err := s.DB.WithContext(ctx).Raw(`
		SELECT COALESCE(SUM(prompt_tokens + completion_tokens), 0)::bigint
		FROM logs WHERE user_id = ? AND type = 2 AND created_at >= ?`,
		userID, monthStart).Scan(&out.TotalTokens).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	if err := s.DB.WithContext(ctx).Raw(`
		SELECT l.token_id AS token_id,
		       COALESCE(t.name, CASE WHEN l.token_id = 0 THEN 'Playground' ELSE 'API Key' END) AS name,
		       COALESCE(SUM(CASE WHEN l.status = 1 THEN l.quota ELSE 0 END), 0)::bigint AS spend,
		       COUNT(*)::bigint AS requests
		FROM logs l LEFT JOIN tokens t ON t.id = l.token_id
		WHERE l.user_id = ? AND l.type = 2 AND l.created_at >= ?
		GROUP BY l.token_id, t.name
		ORDER BY spend DESC, requests DESC
		LIMIT 5`, userID, monthStart).Scan(&out.TokenShare).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	if err := s.DB.WithContext(ctx).
		Where("user_id = ? AND type = 2", userID).
		Order("id DESC").Limit(10).Find(&out.RecentLogs).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	return out, nil
}
