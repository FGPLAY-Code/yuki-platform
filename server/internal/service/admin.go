package service

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"gorm.io/gorm"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/model"
)

type UserFilter struct {
	Query    string
	Group    string
	Status   *int
	Page     int
	PageSize int
}

type LogFilter struct {
	Type      *int
	UserID    *uint64
	Model     string
	Status    *int
	RequestID string
	From      *time.Time
	To        *time.Time
	Page      int
	PageSize  int
}

type UpdateUserInput struct {
	DeltaQuota *int64  `json:"deltaQuota"`
	SetStatus  *int    `json:"status"`
	Group      *string `json:"group"`
	Role       *int    `json:"role"`
	Note       string  `json:"note"`
}

type TrendPoint struct {
	Label    string `json:"label"`
	Spend    int64  `json:"spend"`
	Requests int64  `json:"requests"`
}

type ModelShare struct {
	Name  string `json:"name"`
	Quota int64  `json:"quota"`
}

type AdminAlert struct {
	Level  string `json:"level"`
	Title  string `json:"title"`
	Detail string `json:"detail"`
	Time   string `json:"time"`
}

type AdminStats struct {
	Users           int64        `json:"users"`
	TodaySpend      int64        `json:"todaySpend"`
	TodayRequests   int64        `json:"todayRequests"`
	ActiveUsers     int64        `json:"activeUsers"`
	Channels        int64        `json:"channels"`
	HealthyChannels int64        `json:"healthyChannels"`
	Trend           []TrendPoint `json:"trend"`
	ModelShare      []ModelShare `json:"modelShare"`
	Alerts          []AdminAlert `json:"alerts"`
}

type PriceInput struct {
	ModelRatio      float64 `json:"modelRatio"`
	CompletionRatio float64 `json:"completionRatio"`
	QuotaPerCall    int64   `json:"quotaPerCall"`
	Enabled         bool    `json:"enabled"`
	// Status 为空表示保持当前状态；1=已上架 2=暂停服务 3=已下架。
	Status *int `json:"status"`
	// 成本价可留空（null）表示未知；0 表示上游免费。
	CostModelRatio      *float64 `json:"costModelRatio"`
	CostCompletionRatio *float64 `json:"costCompletionRatio"`
}

// AdminPricing 是管理端计价视图，比公开 DTO 多出上游成本与内部状态字段。
type AdminPricing struct {
	ModelName           string    `json:"modelName"`
	ModelRatio          float64   `json:"modelRatio"`
	CompletionRatio     float64   `json:"completionRatio"`
	QuotaPerCall        int64     `json:"quotaPerCall"`
	Enabled             bool      `json:"enabled"`
	Status              int       `json:"status"`
	CostModelRatio      *float64  `json:"costModelRatio"`
	CostCompletionRatio *float64  `json:"costCompletionRatio"`
	UpdatedAt           time.Time `json:"updatedAt"`
}

// ── 用户管理 ─────────────────────────────────────────────

func (s *Service) ListUsers(ctx context.Context, f UserFilter) ([]model.User, int64, error) {
	q := s.DB.WithContext(ctx).Model(&model.User{})
	if f.Query != "" {
		like := "%" + strings.TrimSpace(f.Query) + "%"
		q = q.Where("username ILIKE ? OR email ILIKE ?", like, like)
	}
	if f.Group != "" {
		q = q.Where("group = ?", f.Group)
	}
	if f.Status != nil {
		q = q.Where("status = ?", *f.Status)
	}
	var total int64
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, apperr.Internal(err)
	}
	var rows []model.User
	if err := q.Order("id DESC").
		Offset((f.Page - 1) * f.PageSize).Limit(f.PageSize).
		Find(&rows).Error; err != nil {
		return nil, 0, apperr.Internal(err)
	}
	return rows, total, nil
}

func (s *Service) GetUser(ctx context.Context, id uint64) (*model.User, error) {
	var user model.User
	if err := s.DB.WithContext(ctx).First(&user, id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, apperr.NotFound("用户不存在")
		}
		return nil, apperr.Internal(err)
	}
	return &user, nil
}

func (s *Service) UpdateUser(ctx context.Context, admin *model.User, id uint64, in UpdateUserInput, ip string) (*model.User, error) {
	target, err := s.GetUser(ctx, id)
	if err != nil {
		return nil, err
	}
	if admin.Role < model.RoleAdmin {
		return nil, apperr.Forbidden("无权操作")
	}
	if target.Role >= model.RoleSuperAdmin && admin.Role < model.RoleSuperAdmin {
		return nil, apperr.Forbidden("仅超级管理员可操作超级管理员")
	}

	updates := map[string]any{}

	if in.Role != nil {
		if admin.Role < model.RoleSuperAdmin {
			return nil, apperr.Forbidden("仅超级管理员可修改角色")
		}
		if target.ID == admin.ID {
			return nil, apperr.Invalid("不能修改自己的角色")
		}
		if *in.Role != model.RoleUser && *in.Role != model.RoleAdmin && *in.Role != model.RoleSuperAdmin {
			return nil, apperr.Invalid("非法角色")
		}
		updates["role"] = *in.Role
	}

	if in.Group != nil {
		group := strings.TrimSpace(*in.Group)
		if group == "" || len(group) > 32 {
			return nil, apperr.Invalid("分组需为 1–32 个字符")
		}
		updates["group"] = group
	}

	var newQuota int64
	if in.DeltaQuota != nil && *in.DeltaQuota != 0 {
		err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
			row := tx.Raw(
				`UPDATE users SET quota = quota + ?, updated_at = now()
				 WHERE id = ? AND quota + ? >= 0
				 RETURNING quota`,
				*in.DeltaQuota, id, *in.DeltaQuota,
			).Row()
			if err := row.Scan(&newQuota); err != nil {
				return apperr.Invalid("调整后余额不能为负数")
			}
			return tx.Create(&model.Log{
				Type:      model.LogTypeAdmin,
				UserID:    id,
				Quota:     abs64(*in.DeltaQuota),
				Content:   fmt.Sprintf("管理员调整额度：%+d quota；%s", *in.DeltaQuota, in.Note),
				RequestID: s.newRequestID(),
				IP:        ip,
				Status:    model.LogStatusSuccess,
				CreatedAt: time.Now().UTC(),
			}).Error
		})
		if err != nil {
			if _, ok := err.(*apperr.Error); ok {
				return nil, err
			}
			return nil, apperr.Internal(err)
		}
		s.Store.InvalidateQuota(ctx, id)
	}

	if in.SetStatus != nil {
		if *in.SetStatus != model.UserStatusActive && *in.SetStatus != model.UserStatusDisabled && *in.SetStatus != model.UserStatusBanned {
			return nil, apperr.Invalid("非法用户状态")
		}
		if target.ID == admin.ID && *in.SetStatus != model.UserStatusActive {
			return nil, apperr.Invalid("不能封禁自己")
		}
		updates["status"] = *in.SetStatus
		if *in.SetStatus == model.UserStatusActive {
			s.Store.UnblockUser(ctx, id)
		} else {
			s.Store.BlockUser(ctx, id)
		}
	}

	if len(updates) > 0 {
		if err := s.DB.WithContext(ctx).Model(&model.User{}).Where("id = ?", id).Updates(updates).Error; err != nil {
			return nil, apperr.Internal(err)
		}
	}

	s.Store.InvalidateQuota(ctx, id)
	detail := fmt.Sprintf("deltaQuota=%v status=%v group=%v role=%v note=%s",
		in.DeltaQuota, in.SetStatus, in.Group, in.Role, in.Note)
	s.Audit(ctx, admin, "调整用户", fmt.Sprintf("用户 #%d %s", id, target.Username), detail, ip)
	return s.GetUser(ctx, id)
}

func (s *Service) DeleteUser(ctx context.Context, admin *model.User, id uint64, ip string) error {
	if admin.Role < model.RoleSuperAdmin {
		return apperr.Forbidden("仅超级管理员可删除用户")
	}
	if id == admin.ID {
		return apperr.Invalid("不能删除自己")
	}
	target, err := s.GetUser(ctx, id)
	if err != nil {
		return err
	}
	if target.Role >= model.RoleSuperAdmin {
		return apperr.Forbidden("不能删除超级管理员")
	}
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("user_id = ?", id).Delete(&model.Token{}).Error; err != nil {
			return err
		}
		return tx.Delete(&model.User{}, id).Error
	})
	if err != nil {
		return apperr.Internal(err)
	}
	s.Store.InvalidateQuota(ctx, id)
	s.Audit(ctx, admin, "删除用户", fmt.Sprintf("用户 #%d %s", id, target.Username), "", ip)
	return nil
}

// ── 日志 ─────────────────────────────────────────────────

func (s *Service) ListLogs(ctx context.Context, f LogFilter) ([]model.Log, int64, error) {
	q := s.DB.WithContext(ctx).Model(&model.Log{}).
		Joins("LEFT JOIN tokens ON tokens.id = logs.token_id").
		Joins("LEFT JOIN channels ON channels.id = logs.channel_id").
		Joins("LEFT JOIN users ON users.id = logs.user_id")
	if f.Type != nil {
		q = q.Where("logs.type = ?", *f.Type)
	}
	if f.UserID != nil {
		q = q.Where("logs.user_id = ?", *f.UserID)
	}
	if f.Model != "" {
		q = q.Where("logs.model_name ILIKE ?", "%"+f.Model+"%")
	}
	if f.Status != nil {
		q = q.Where("logs.status = ?", *f.Status)
	}
	if f.RequestID != "" {
		q = q.Where("logs.request_id = ?", f.RequestID)
	}
	if f.From != nil {
		q = q.Where("logs.created_at >= ?", *f.From)
	}
	if f.To != nil {
		q = q.Where("logs.created_at < ?", *f.To)
	}
	var total int64
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, apperr.Internal(err)
	}
	var rows []model.Log
	if err := q.Select(`logs.*,
			COALESCE(tokens.name, '') AS token_name,
			COALESCE(channels.name, '') AS channel_name,
			COALESCE(users.username, '') AS user_name`).
		Order("logs.id DESC").
		Offset((f.Page - 1) * f.PageSize).Limit(f.PageSize).
		Scan(&rows).Error; err != nil {
		return nil, 0, apperr.Internal(err)
	}
	return rows, total, nil
}

func (s *Service) ListAuditLogs(ctx context.Context, page, pageSize int, query string) ([]model.AuditLog, int64, error) {
	q := s.DB.WithContext(ctx).Model(&model.AuditLog{})
	if keyword := strings.TrimSpace(query); keyword != "" {
		like := "%" + keyword + "%"
		q = q.Where("actor_name ILIKE ? OR action ILIKE ? OR target ILIKE ?", like, like, like)
	}
	var total int64
	if err := q.Count(&total).Error; err != nil {
		return nil, 0, apperr.Internal(err)
	}
	var rows []model.AuditLog
	if err := q.Order("id DESC").
		Offset((page - 1) * pageSize).Limit(pageSize).
		Find(&rows).Error; err != nil {
		return nil, 0, apperr.Internal(err)
	}
	return rows, total, nil
}

// ── 统计 ─────────────────────────────────────────────────

func (s *Service) AdminStats(ctx context.Context) (*AdminStats, error) {
	now := time.Now().UTC()
	today := now.Truncate(24 * time.Hour)
	monthAgo := now.AddDate(0, 0, -30)

	stats := &AdminStats{}
	if err := s.DB.WithContext(ctx).Model(&model.User{}).Count(&stats.Users).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	if err := s.DB.WithContext(ctx).Model(&model.Channel{}).Count(&stats.Channels).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	if err := s.DB.WithContext(ctx).Model(&model.Channel{}).
		Where("status = ?", model.ChannelStatusEnabled).Count(&stats.HealthyChannels).Error; err != nil {
		return nil, apperr.Internal(err)
	}

	type row struct {
		Spend    int64
		Requests int64
	}
	var todayRow row
	if err := s.DB.WithContext(ctx).Raw(`
		SELECT COALESCE(SUM(quota), 0)::bigint AS spend, COUNT(*)::bigint AS requests
		FROM logs WHERE type = 2 AND status = 1 AND created_at >= ?`, today).
		Scan(&todayRow).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	stats.TodaySpend = todayRow.Spend
	stats.TodayRequests = todayRow.Requests

	var active int64
	if err := s.DB.WithContext(ctx).Model(&model.Log{}).
		Where("type = 2 AND created_at >= ?", now.AddDate(0, 0, -7)).
		Distinct("user_id").Count(&active).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	stats.ActiveUsers = active

	trend, err := s.dailyTrend(ctx, nil, monthAgo, 31)
	if err != nil {
		return nil, err
	}
	stats.Trend = trend

	share, err := s.modelShare(ctx, nil, monthAgo)
	if err != nil {
		return nil, err
	}
	stats.ModelShare = share
	stats.Alerts = s.buildAlerts(ctx)
	return stats, nil
}

func (s *Service) buildAlerts(ctx context.Context) []AdminAlert {
	var channels []model.Channel
	_ = s.DB.WithContext(ctx).Where("status <> ?", model.ChannelStatusEnabled).Find(&channels).Error
	alerts := make([]AdminAlert, 0, len(channels)+1)
	for _, ch := range channels {
		level := "warning"
		title := ch.Name + " 渠道已降级"
		if ch.Status == model.ChannelStatusAutoBan {
			level = "danger"
			title = ch.Name + " 渠道已自动禁用"
		}
		alerts = append(alerts, AdminAlert{
			Level: level, Title: title,
			Detail: fmt.Sprintf("连续失败 %d 次 · 最近失败 %s", ch.FailCount, formatAlertTime(ch.LastFailAt)),
			Time:   time.Now().UTC().Format("15:04"),
		})
	}
	return alerts
}

// ChannelStat 是渠道今日运行指标。
type ChannelStat struct {
	Requests   int64
	Errors     int64
	AvgLatency float64
}

func (s *Service) ChannelStatsSince(ctx context.Context, since time.Time) (map[uint64]ChannelStat, error) {
	type row struct {
		ChannelID  uint64
		Requests   int64
		Errors     int64
		AvgLatency float64
	}
	var rows []row
	err := s.DB.WithContext(ctx).Raw(`
		SELECT channel_id,
		       COUNT(*)::bigint AS requests,
		       COUNT(*) FILTER (WHERE status = 2)::bigint AS errors,
		       COALESCE(AVG(latency_ms), 0)::float8 AS avg_latency
		FROM logs
		WHERE type = 2 AND created_at >= ? AND channel_id > 0
		GROUP BY channel_id`, since).Scan(&rows).Error
	if err != nil {
		return nil, apperr.Internal(err)
	}
	out := make(map[uint64]ChannelStat, len(rows))
	for _, row := range rows {
		out[row.ChannelID] = ChannelStat{Requests: row.Requests, Errors: row.Errors, AvgLatency: row.AvgLatency}
	}
	return out, nil
}

// ModelAvailability 用于控制台模型广场展示渠道数量。
type ModelAvailability struct {
	Name     string `json:"name"`
	Channels int64  `json:"channels"`
}

func (s *Service) AvailableModels(ctx context.Context, group string) ([]ModelAvailability, error) {
	if group == "" {
		group = "default"
	}
	var rows []ModelAvailability
	err := s.DB.WithContext(ctx).Raw(`
		SELECT abilities.model AS name, COUNT(*)::bigint AS channels
		FROM abilities
		JOIN channels ON channels.id = abilities.channel_id
		JOIN model_pricings ON model_pricings.model_name = abilities.model
		WHERE abilities.group = ? AND abilities.enabled = true
		  AND channels.status = 1 AND model_pricings.enabled = true
		GROUP BY abilities.model
		ORDER BY abilities.model`, group).Scan(&rows).Error
	if err != nil {
		return nil, apperr.Internal(err)
	}
	return rows, nil
}

// PublicPricing 返回公开模型目录：已上架 + 暂停服务（后者标记为维护中）。
// 已下架模型不参与展示；状态名不对用户暴露，只输出 active/maintenance。
func (s *Service) PublicPricing(ctx context.Context) ([]model.ModelPricing, error) {
	var rows []model.ModelPricing
	if err := s.DB.WithContext(ctx).Raw(`
		SELECT *
		FROM model_pricings
		WHERE enabled = true AND status IN (?, ?)
		ORDER BY model_name`, model.ModelStatusActive, model.ModelStatusSuspended).Scan(&rows).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	for i := range rows {
		if rows[i].Status == model.ModelStatusSuspended {
			rows[i].ServiceStatus = "maintenance"
		} else {
			rows[i].ServiceStatus = "active"
		}
	}
	return rows, nil
}

// ── 计价 ─────────────────────────────────────────────────

func (s *Service) ListPricing(ctx context.Context) ([]AdminPricing, error) {
	var rows []AdminPricing
	if err := s.DB.WithContext(ctx).Model(&model.ModelPricing{}).
		Select("model_name, model_ratio, completion_ratio, quota_per_call, enabled, status, cost_model_ratio, cost_completion_ratio, updated_at").
		Order("model_name ASC").Find(&rows).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	return rows, nil
}

func (s *Service) UpdatePricing(ctx context.Context, admin *model.User, modelName string, in PriceInput, ip string) (*AdminPricing, error) {
	modelName = strings.TrimSpace(modelName)
	if modelName == "" || len(modelName) > 64 {
		return nil, apperr.Invalid("模型名不合法")
	}
	if in.ModelRatio < 0 || in.CompletionRatio < 0 || in.QuotaPerCall < 0 {
		return nil, apperr.Invalid("价格不能为负数")
	}
	if (in.CostModelRatio != nil && *in.CostModelRatio < 0) ||
		(in.CostCompletionRatio != nil && *in.CostCompletionRatio < 0) {
		return nil, apperr.Invalid("成本价不能为负数")
	}
	if in.CostCompletionRatio != nil && in.CostModelRatio == nil {
		return nil, apperr.Invalid("设置输出成本前请先设置输入成本")
	}

	// 保持未显式传入时的原状态；新模型默认已上架。
	currentStatus := model.ModelStatusActive
	var existing model.ModelPricing
	switch err := s.DB.WithContext(ctx).Select("status").Where("model_name = ?", modelName).First(&existing).Error; {
	case err == nil:
		currentStatus = existing.Status
	case !errors.Is(err, gorm.ErrRecordNotFound):
		return nil, apperr.Internal(err)
	}
	nextStatus := currentStatus
	if in.Status != nil {
		if *in.Status < model.ModelStatusActive || *in.Status > model.ModelStatusDelisted {
			return nil, apperr.Invalid("非法的模型状态")
		}
		nextStatus = *in.Status
	}
	// 手动上架前必须有可用渠道，否则广场会显示服务中但请求必然失败。
	if in.Status != nil && nextStatus == model.ModelStatusActive {
		var available int64
		if err := s.DB.WithContext(ctx).Table("abilities").
			Joins("JOIN channels ON channels.id = abilities.channel_id").
			Where("abilities.model = ? AND abilities.enabled = true AND channels.status = ?",
				modelName, model.ChannelStatusEnabled).
			Count(&available).Error; err != nil {
			return nil, apperr.Internal(err)
		}
		if available == 0 {
			return nil, apperr.Invalid("该模型没有可用渠道，请先在渠道中添加后再上架")
		}
	}

	// 用显式 UPSERT，避免 GORM 对 0 值字段套用数据库默认 1（免费模型倍率必须能写 0）。
	// 成本列允许 NULL，表示“成本未知”，与 0（上游免费）严格区分。
	if err := s.DB.WithContext(ctx).Exec(`
		INSERT INTO model_pricings
			(model_name, model_ratio, completion_ratio, quota_per_call, enabled, status,
			 cost_model_ratio, cost_completion_ratio, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, now())
		ON CONFLICT (model_name) DO UPDATE SET
			model_ratio = EXCLUDED.model_ratio,
			completion_ratio = EXCLUDED.completion_ratio,
			quota_per_call = EXCLUDED.quota_per_call,
			enabled = EXCLUDED.enabled,
			status = EXCLUDED.status,
			cost_model_ratio = EXCLUDED.cost_model_ratio,
			cost_completion_ratio = EXCLUDED.cost_completion_ratio,
			updated_at = now()`,
		modelName, in.ModelRatio, in.CompletionRatio, in.QuotaPerCall, in.Enabled, nextStatus,
		in.CostModelRatio, in.CostCompletionRatio,
	).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	var row AdminPricing
	if err := s.DB.WithContext(ctx).Model(&model.ModelPricing{}).
		Select("model_name, model_ratio, completion_ratio, quota_per_call, enabled, status, cost_model_ratio, cost_completion_ratio, updated_at").
		Where("model_name = ?", modelName).First(&row).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	s.InvalidatePricing()
	s.Audit(ctx, admin, "更新模型计价", modelName,
		fmt.Sprintf("倍率 %.4f，补全倍率 %.4f，按次 %d，启用 %v，状态 %s，成本 %s / %s",
			in.ModelRatio, in.CompletionRatio, in.QuotaPerCall, in.Enabled,
			modelStatusLabel(nextStatus),
			formatCostRatio(in.CostModelRatio), formatCostRatio(in.CostCompletionRatio)), ip)
	return &row, nil
}

func modelStatusLabel(status int) string {
	switch status {
	case model.ModelStatusActive:
		return "已上架"
	case model.ModelStatusSuspended:
		return "暂停服务"
	case model.ModelStatusDelisted:
		return "已下架"
	default:
		return fmt.Sprintf("未知(%d)", status)
	}
}

func formatCostRatio(v *float64) string {
	if v == nil {
		return "未知"
	}
	return fmt.Sprintf("%.4f", *v)
}

// DeletePricing 删除一个模型计价。
func (s *Service) DeletePricing(ctx context.Context, admin *model.User, modelName, ip string) error {
	res := s.DB.WithContext(ctx).Where("model_name = ?", modelName).Delete(&model.ModelPricing{})
	if res.Error != nil {
		return apperr.Internal(res.Error)
	}
	if res.RowsAffected == 0 {
		return apperr.NotFound("模型计价不存在")
	}
	s.InvalidatePricing()
	s.Audit(ctx, admin, "删除模型计价", modelName, "", ip)
	return nil
}

// ── 趋势查询 ─────────────────────────────────────────────

func (s *Service) dailyTrend(ctx context.Context, userID *uint64, from time.Time, days int) ([]TrendPoint, error) {
	query := s.DB.WithContext(ctx).Raw(`
		SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'MM-DD') AS label,
		       COALESCE(SUM(quota), 0)::bigint AS spend,
		       COUNT(*)::bigint AS requests
		FROM logs
		WHERE type = 2 AND status = 1 AND created_at >= ?
		GROUP BY 1`, from)
	if userID != nil {
		query = s.DB.WithContext(ctx).Raw(`
			SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'UTC'), 'MM-DD') AS label,
			       COALESCE(SUM(quota), 0)::bigint AS spend,
			       COUNT(*)::bigint AS requests
			FROM logs
			WHERE type = 2 AND status = 1 AND user_id = ? AND created_at >= ?
			GROUP BY 1`, *userID, from)
	}
	var rows []TrendPoint
	if err := query.Scan(&rows).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	found := make(map[string]TrendPoint, len(rows))
	for _, row := range rows {
		found[row.Label] = row
	}
	out := make([]TrendPoint, 0, days)
	for i := days - 1; i >= 0; i-- {
		day := time.Now().UTC().AddDate(0, 0, -i)
		label := day.Format("01-02")
		if row, ok := found[label]; ok {
			out = append(out, row)
		} else {
			out = append(out, TrendPoint{Label: label})
		}
	}
	return out, nil
}

func (s *Service) modelShare(ctx context.Context, userID *uint64, from time.Time) ([]ModelShare, error) {
	query := s.DB.WithContext(ctx).Raw(`
		SELECT model_name AS name, COALESCE(SUM(quota), 0)::bigint AS quota
		FROM logs
		WHERE type = 2 AND status = 1 AND created_at >= ?
		GROUP BY model_name
		ORDER BY quota DESC
		LIMIT 6`, from)
	if userID != nil {
		query = s.DB.WithContext(ctx).Raw(`
			SELECT model_name AS name, COALESCE(SUM(quota), 0)::bigint AS quota
			FROM logs
			WHERE type = 2 AND status = 1 AND user_id = ? AND created_at >= ?
			GROUP BY model_name
			ORDER BY quota DESC
			LIMIT 6`, *userID, from)
	}
	var rows []ModelShare
	if err := query.Scan(&rows).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	return rows, nil
}

func formatAlertTime(t *time.Time) string {
	if t == nil {
		return "未知"
	}
	return t.UTC().Format("15:04")
}

func abs64(v int64) int64 {
	if v < 0 {
		return -v
	}
	return v
}
