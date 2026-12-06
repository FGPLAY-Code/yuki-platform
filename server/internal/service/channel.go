package service

import (
	"context"
	"errors"
	"fmt"
	"io"
	"math/rand"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/lib/pq"
	"gorm.io/gorm"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/model"
)

// ChannelInput 管理端创建/编辑渠道。编辑时 APIKey 留空表示不修改。
type ChannelInput struct {
	Name         string            `json:"name"`
	Type         int               `json:"type"`
	BaseURL      string            `json:"baseUrl"`
	APIKey       string            `json:"apiKey"`
	Models       []string          `json:"models"`
	ModelMapping map[string]string `json:"modelMapping"`
	Groups       []string          `json:"groups"`
	Weight       int               `json:"weight"`
	Priority     int               `json:"priority"`
	Status       *int              `json:"status"`
	TestModel    string            `json:"testModel"`
	AutoBan      *bool             `json:"autoBan"`
}

type TestResult struct {
	OK        bool   `json:"ok"`
	LatencyMs int    `json:"latencyMs"`
	Status    int    `json:"status"`
	Message   string `json:"message"`
}

func (s *Service) ListChannels(ctx context.Context) ([]model.Channel, error) {
	var rows []model.Channel
	if err := s.DB.WithContext(ctx).Order("priority DESC, id ASC").Find(&rows).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	return rows, nil
}

func (s *Service) GetChannel(ctx context.Context, id uint64) (*model.Channel, error) {
	var ch model.Channel
	if err := s.DB.WithContext(ctx).First(&ch, id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, apperr.NotFound("渠道不存在")
		}
		return nil, apperr.Internal(err)
	}
	return &ch, nil
}

func (s *Service) CreateChannel(ctx context.Context, admin *model.User, in ChannelInput, ip string) (*model.Channel, error) {
	ch, err := s.buildChannel(nil, in)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(in.APIKey) == "" {
		return nil, apperr.Invalid("请填写上游密钥")
	}
	enc, err := s.Cipher.Encrypt([]byte(strings.TrimSpace(in.APIKey)))
	if err != nil {
		return nil, apperr.Internal(err)
	}
	ch.APIKeyEnc = enc

	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(ch).Error; err != nil {
			return err
		}
		return s.syncAbilities(tx, ch)
	})
	if err != nil {
		return nil, apperr.Internal(err)
	}
	s.Audit(ctx, admin, "创建渠道", fmt.Sprintf("渠道 #%d %s", ch.ID, ch.Name), in.BaseURL, ip)
	return ch, nil
}

func (s *Service) UpdateChannel(ctx context.Context, admin *model.User, id uint64, in ChannelInput, ip string) (*model.Channel, error) {
	existing, err := s.GetChannel(ctx, id)
	if err != nil {
		return nil, err
	}
	updated, err := s.buildChannel(existing, in)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(in.APIKey) != "" {
		enc, err := s.Cipher.Encrypt([]byte(strings.TrimSpace(in.APIKey)))
		if err != nil {
			return nil, apperr.Internal(err)
		}
		updated.APIKeyEnc = enc
	}

	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&model.Channel{}).Where("id = ?", id).Select(
			"name", "type", "base_url", "api_key_enc", "models", "model_mapping",
			"groups", "weight", "priority", "status", "test_model", "auto_ban", "updated_at",
		).Updates(updated).Error; err != nil {
			return err
		}
		return s.syncAbilities(tx, updated)
	})
	if err != nil {
		return nil, apperr.Internal(err)
	}
	s.Audit(ctx, admin, "更新渠道", fmt.Sprintf("渠道 #%d %s", id, updated.Name), in.BaseURL, ip)
	return s.GetChannel(ctx, id)
}

func (s *Service) DeleteChannel(ctx context.Context, admin *model.User, id uint64, ip string) error {
	ch, err := s.GetChannel(ctx, id)
	if err != nil {
		return err
	}
	err = s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("channel_id = ?", id).Delete(&model.Ability{}).Error; err != nil {
			return err
		}
		return tx.Delete(&model.Channel{}, id).Error
	})
	if err != nil {
		return apperr.Internal(err)
	}
	s.Audit(ctx, admin, "删除渠道", fmt.Sprintf("渠道 #%d %s", id, ch.Name), "", ip)
	return nil
}

func (s *Service) SetChannelStatus(ctx context.Context, admin *model.User, id uint64, status int, ip string) error {
	if status != model.ChannelStatusEnabled && status != model.ChannelStatusDisabled {
		return apperr.Invalid("非法渠道状态")
	}
	if _, err := s.GetChannel(ctx, id); err != nil {
		return err
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&model.Channel{}).Where("id = ?", id).Update("status", status).Error; err != nil {
			return err
		}
		return tx.Model(&model.Ability{}).Where("channel_id = ?", id).
			Update("enabled", status == model.ChannelStatusEnabled).Error
	})
	if err != nil {
		return apperr.Internal(err)
	}
	action := "启用渠道"
	if status == model.ChannelStatusDisabled {
		action = "停用渠道"
	}
	s.Audit(ctx, admin, action, fmt.Sprintf("渠道 #%d", id), "", ip)
	return nil
}

// TestChannel 按协议真实探活上游，并维护健康状态。
func (s *Service) TestChannel(ctx context.Context, ch *model.Channel) (*TestResult, error) {
	key, err := s.Cipher.Decrypt(ch.APIKeyEnc)
	if err != nil {
		return nil, apperr.Internal(err)
	}

	req, err := channelProbe(ch, string(key))
	if err != nil {
		return nil, apperr.Invalid("Base URL 不合法")
	}
	req = req.WithContext(ctx)
	client := &http.Client{Timeout: 15 * time.Second}
	start := time.Now()
	resp, err := client.Do(req)
	// 有些 OpenAI 兼容上游（如 Cloudflare Workers AI）不提供 /models：
	// 返回 404/405 时退化为 1 token 的 chat 探活，避免把这类渠道误判为不可用。
	if err == nil && resp != nil &&
		(resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusMethodNotAllowed) &&
		(ch.Type == model.ChannelTypeOpenAI || ch.Type == model.ChannelTypeCustom) {
		_ = resp.Body.Close()
		if fallback, ferr := channelChatProbe(ch, string(key)); ferr == nil {
			start = time.Now()
			resp, err = client.Do(fallback.WithContext(ctx))
		}
	}
	latency := int(time.Since(start).Milliseconds())
	now := time.Now().UTC()

	result := &TestResult{LatencyMs: latency}
	if err != nil {
		result.Message = "连接上游失败"
		s.recordChannelFailure(ctx, ch, now)
		return result, nil
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 64*1024))
	result.Status = resp.StatusCode

	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		result.OK = true
		result.Message = "连接正常"
		_ = s.DB.WithContext(ctx).Model(&model.Channel{}).Where("id = ?", ch.ID).Updates(map[string]any{
			"fail_count":   0,
			"last_test_at": now,
			"status": gorm.Expr(
				"CASE WHEN status = ? THEN ? ELSE status END",
				model.ChannelStatusAutoBan, model.ChannelStatusEnabled,
			),
		}).Error
		var fresh model.Channel
		if err := s.DB.WithContext(ctx).First(&fresh, ch.ID).Error; err == nil && fresh.Status == model.ChannelStatusEnabled {
			_ = s.DB.WithContext(ctx).Model(&model.Ability{}).
				Where("channel_id = ?", ch.ID).Update("enabled", true).Error
			if ch.Status == model.ChannelStatusAutoBan {
				s.Events.Publish(Event{
					Type: "channel", Level: "info", ChannelID: ch.ID,
					Title: "渠道已恢复", Detail: ch.Name,
				})
			}
		}
		return result, nil
	}

	result.Message = fmt.Sprintf("上游返回 %d", resp.StatusCode)
	s.recordChannelFailure(ctx, ch, now)
	return result, nil
}

func (s *Service) recordChannelFailure(ctx context.Context, ch *model.Channel, at time.Time) {
	updates := map[string]any{
		"fail_count":   gorm.Expr("fail_count + 1"),
		"last_fail_at": at,
		"last_test_at": at,
	}
	if ch.AutoBan {
		updates["status"] = gorm.Expr(
			"CASE WHEN status = ? AND fail_count + 1 >= 3 THEN ? ELSE status END",
			model.ChannelStatusEnabled, model.ChannelStatusAutoBan,
		)
	}
	if err := s.DB.WithContext(ctx).Model(&model.Channel{}).Where("id = ?", ch.ID).Updates(updates).Error; err != nil {
		s.Log.Error("update channel health failed", "err", err, "channel", ch.ID)
	}
	var fresh model.Channel
	if err := s.DB.WithContext(ctx).First(&fresh, ch.ID).Error; err == nil && fresh.Status != model.ChannelStatusEnabled {
		_ = s.DB.WithContext(ctx).Model(&model.Ability{}).Where("channel_id = ?", ch.ID).Update("enabled", false).Error
		if fresh.Status == model.ChannelStatusAutoBan {
			s.Events.Publish(Event{
				Type: "channel", Level: "danger", ChannelID: ch.ID,
				Title: "渠道已自动禁用", Detail: fmt.Sprintf("%s 连续失败 %d 次", ch.Name, fresh.FailCount),
			})
		}
	}
}

// ChannelSuggestion 是基于近 7 天错误率/延迟的权重调整建议。
type ChannelSuggestion struct {
	ChannelID       uint64  `json:"channelId"`
	Name            string  `json:"name"`
	CurrentWeight   int     `json:"currentWeight"`
	SuggestedWeight int     `json:"suggestedWeight"`
	Requests        int64   `json:"requests"`
	ErrorRate       float64 `json:"errorRate"`
	AvgLatencyMs    int64   `json:"avgLatencyMs"`
	Reason          string  `json:"reason"`
}

// ChannelSuggestions 生成渠道权重调优建议；样本少于 20 条的渠道不参与。
func (s *Service) ChannelSuggestions(ctx context.Context) ([]ChannelSuggestion, error) {
	since := time.Now().UTC().AddDate(0, 0, -7)
	type row struct {
		ChannelID uint64  `gorm:"column:channel_id"`
		Total     int64   `gorm:"column:total"`
		Success   int64   `gorm:"column:success"`
		Latency   float64 `gorm:"column:latency"`
	}
	var rows []row
	if err := s.DB.WithContext(ctx).Raw(`
		SELECT channel_id,
		       COUNT(*)::bigint AS total,
		       COUNT(*) FILTER (WHERE status = 1)::bigint AS success,
		       COALESCE(AVG(latency_ms) FILTER (WHERE status = 1), 0)::float8 AS latency
		FROM logs
		WHERE type = 2 AND channel_id > 0 AND created_at >= ?
		GROUP BY channel_id`, since).Scan(&rows).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	if len(rows) == 0 {
		return []ChannelSuggestion{}, nil
	}
	var channels []model.Channel
	if err := s.DB.WithContext(ctx).Find(&channels).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	byID := make(map[uint64]model.Channel, len(channels))
	for _, ch := range channels {
		byID[ch.ID] = ch
	}

	out := make([]ChannelSuggestion, 0, len(rows))
	for _, r := range rows {
		if r.Total < 20 {
			continue
		}
		ch, ok := byID[r.ChannelID]
		if !ok {
			continue
		}
		weight := ch.Weight
		if weight < 1 {
			weight = 1
		}
		errRate := float64(r.Total-r.Success) / float64(r.Total) * 100
		suggested := weight
		reason := ""
		switch {
		case errRate > 15:
			suggested = weight / 2
			reason = fmt.Sprintf("错误率 %.1f%%，建议降权", errRate)
		case r.Latency > 5000:
			suggested = weight / 2
			reason = fmt.Sprintf("平均延迟 %dms，建议降权", int64(r.Latency))
		case errRate < 2 && r.Latency < 800:
			suggested = weight * 2
			reason = "健康且低延迟，可提高权重"
		default:
			continue
		}
		if suggested < 1 {
			suggested = 1
		}
		if suggested > 100 {
			suggested = 100
		}
		if suggested == weight {
			continue
		}
		out = append(out, ChannelSuggestion{
			ChannelID: ch.ID, Name: ch.Name,
			CurrentWeight: weight, SuggestedWeight: suggested,
			Requests: r.Total, ErrorRate: errRate, AvgLatencyMs: int64(r.Latency),
			Reason: reason,
		})
	}
	return out, nil
}

// ApplyChannelSuggestions 一次性应用所有建议权重，并写入审计。
func (s *Service) ApplyChannelSuggestions(ctx context.Context, admin *model.User, ip string) (int, error) {
	items, err := s.ChannelSuggestions(ctx)
	if err != nil {
		return 0, err
	}
	applied := 0
	for _, item := range items {
		if err := s.DB.WithContext(ctx).Model(&model.Channel{}).
			Where("id = ?", item.ChannelID).
			Update("weight", item.SuggestedWeight).Error; err != nil {
			return applied, apperr.Internal(err)
		}
		applied++
	}
	if applied > 0 {
		s.Audit(ctx, admin, "应用渠道权重建议", fmt.Sprintf("调整 %d 个渠道", applied), "", ip)
	}
	return applied, nil
}

// SelectChannel 按 group × model 选路：最高优先级层内按权重随机。
func (s *Service) SelectChannel(ctx context.Context, group, modelName string, exclude map[uint64]bool) (*model.Channel, string, error) {
	if group == "" {
		group = "default"
	}
	var candidates []model.Channel
	err := s.DB.WithContext(ctx).
		Joins("JOIN abilities ON abilities.channel_id = channels.id").
		Joins("JOIN model_pricings ON model_pricings.model_name = abilities.model").
		Where("abilities.group = ? AND abilities.model = ? AND abilities.enabled = true AND channels.status = ?",
			group, modelName, model.ChannelStatusEnabled).
		Where("model_pricings.status = ?", model.ModelStatusActive).
		Find(&candidates).Error
	if err != nil {
		return nil, "", apperr.Internal(err)
	}

	// 模型级优先级：abilities.priority 非 0 时覆盖渠道优先级，
	// 用于同一模型的多渠道降级顺序（例如 Qwen3.8 27B：HCN → CF → Groq）。
	var overrides []model.Ability
	if err := s.DB.WithContext(ctx).
		Select("channel_id", "priority").
		Where(`"group" = ? AND model = ? AND priority <> 0`, group, modelName).
		Find(&overrides).Error; err != nil {
		return nil, "", apperr.Internal(err)
	}
	priorityOf := make(map[uint64]int, len(overrides))
	for _, row := range overrides {
		priorityOf[row.ChannelID] = row.Priority
	}
	effective := func(ch model.Channel) int {
		if p, ok := priorityOf[ch.ID]; ok {
			return p
		}
		return ch.Priority
	}

	filtered := candidates[:0]
	maxPriority := -1 << 31
	for _, ch := range candidates {
		if exclude[ch.ID] {
			continue
		}
		filtered = append(filtered, ch)
		if p := effective(ch); p > maxPriority {
			maxPriority = p
		}
	}
	if len(filtered) == 0 {
		return nil, "", apperr.E(404, apperr.CodeModelNotAvailable, "没有可用的上游渠道")
	}

	top := filtered[:0]
	total := 0
	for _, ch := range filtered {
		if effective(ch) == maxPriority {
			top = append(top, ch)
			weight := ch.Weight
			if weight < 1 {
				weight = 1
			}
			total += weight
		}
	}
	pick := rand.Intn(total)
	var selected model.Channel
	for _, ch := range top {
		weight := ch.Weight
		if weight < 1 {
			weight = 1
		}
		if pick < weight {
			selected = ch
			break
		}
		pick -= weight
	}
	if selected.ID == 0 {
		selected = top[0]
	}

	upstreamModel := modelName
	if mapped := selected.ModelMapping.StringMap()[modelName]; mapped != "" {
		upstreamModel = mapped
	}
	return &selected, upstreamModel, nil
}

// ListModels 聚合用户分组可用的模型。
func (s *Service) ListModels(ctx context.Context, group string) ([]string, error) {
	if group == "" {
		group = "default"
	}
	var names []string
	err := s.DB.WithContext(ctx).
		Model(&model.Ability{}).
		Joins("JOIN channels ON channels.id = abilities.channel_id").
		Joins("JOIN model_pricings ON model_pricings.model_name = abilities.model").
		Where("abilities.group = ? AND abilities.enabled = true AND channels.status = ? AND model_pricings.enabled = true AND model_pricings.status = ?",
			group, model.ChannelStatusEnabled, model.ModelStatusActive).
		Distinct().
		Pluck("abilities.model", &names).Error
	if err != nil {
		return nil, apperr.Internal(err)
	}
	return names, nil
}

func (s *Service) DecryptChannelKey(ch *model.Channel) (string, error) {
	raw, err := s.Cipher.Decrypt(ch.APIKeyEnc)
	if err != nil {
		return "", apperr.Internal(err)
	}
	return string(raw), nil
}

func (s *Service) buildChannel(existing *model.Channel, in ChannelInput) (*model.Channel, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" || len(name) > 64 {
		return nil, apperr.Invalid("渠道名称需为 1–64 个字符")
	}
	if !validChannelType(in.Type) {
		return nil, apperr.Invalid("不支持的渠道协议类型")
	}
	base, err := normalizeBaseURL(in.BaseURL, s.Cfg.AllowInsecureUpstream)
	if err != nil {
		return nil, err
	}
	models := uniqueStrings(in.Models)
	if len(models) == 0 {
		return nil, apperr.Invalid("请至少配置一个模型")
	}
	groups := uniqueStrings(in.Groups)
	if len(groups) == 0 {
		groups = []string{"default"}
	}
	if in.ModelMapping != nil {
		for k, v := range in.ModelMapping {
			if strings.TrimSpace(k) == "" || strings.TrimSpace(v) == "" {
				return nil, apperr.Invalid("模型映射不能包含空值")
			}
		}
	}

	ch := &model.Channel{
		Name:         name,
		Type:         in.Type,
		BaseURL:      base,
		Models:       pq.StringArray(models),
		ModelMapping: model.JSONFromMap(in.ModelMapping),
		Groups:       pq.StringArray(groups),
		Weight:       in.Weight,
		Priority:     in.Priority,
		Status:       model.ChannelStatusEnabled,
		TestModel:    strings.TrimSpace(in.TestModel),
		AutoBan:      true,
	}
	if ch.Weight <= 0 {
		ch.Weight = 10
	}
	if in.AutoBan != nil {
		ch.AutoBan = *in.AutoBan
	}
	if in.Status != nil {
		if *in.Status != model.ChannelStatusEnabled && *in.Status != model.ChannelStatusDisabled {
			return nil, apperr.Invalid("非法渠道状态")
		}
		ch.Status = *in.Status
	}
	if existing != nil {
		ch.ID = existing.ID
		ch.APIKeyEnc = existing.APIKeyEnc
		if in.TestModel == "" {
			ch.TestModel = existing.TestModel
		}
		if in.Status == nil {
			ch.Status = existing.Status
		}
	}
	return ch, nil
}

func (s *Service) syncAbilities(tx *gorm.DB, ch *model.Channel) error {
	// 重建路由索引时保留已有的模型级优先级，避免改渠道配置把降级顺序清空。
	var previous []model.Ability
	if err := tx.Select(`"group", model, priority`).
		Where("channel_id = ?", ch.ID).Find(&previous).Error; err != nil {
		return err
	}
	priorityOf := make(map[string]int, len(previous))
	for _, row := range previous {
		if row.Priority != 0 {
			priorityOf[row.Group+"\x00"+row.Model] = row.Priority
		}
	}

	if err := tx.Where("channel_id = ?", ch.ID).Delete(&model.Ability{}).Error; err != nil {
		return err
	}
	enabled := ch.Status == model.ChannelStatusEnabled
	rows := make([]model.Ability, 0, len(ch.Groups)*len(ch.Models))
	for _, group := range ch.Groups {
		for _, name := range ch.Models {
			rows = append(rows, model.Ability{
				Group: group, Model: name, ChannelID: ch.ID, Enabled: enabled,
				Priority: priorityOf[group+"\x00"+name],
			})
		}
	}
	if len(rows) == 0 {
		return nil
	}
	return tx.Create(&rows).Error
}

func validChannelType(t int) bool {
	switch t {
	case model.ChannelTypeOpenAI, model.ChannelTypeAzure, model.ChannelTypeClaude,
		model.ChannelTypeGemini, model.ChannelTypeResponses, model.ChannelTypeCustom:
		return true
	}
	return false
}

func normalizeBaseURL(raw string, allowInsecure bool) (string, error) {
	raw = strings.TrimSpace(raw)
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return "", apperr.Invalid("Base URL 不合法")
	}
	if u.User != nil {
		return "", apperr.Invalid("Base URL 不能包含账号密码")
	}
	if u.Scheme == "https" {
		return strings.TrimRight(raw, "/"), nil
	}
	if u.Scheme == "http" {
		if !allowInsecure {
			return "", apperr.Invalid("Base URL 必须使用 https://")
		}
		host := u.Hostname()
		if host != "localhost" && host != "127.0.0.1" && host != "::1" {
			return "", apperr.Invalid("仅允许本地调试地址使用 http://")
		}
		return strings.TrimRight(raw, "/"), nil
	}
	return "", apperr.Invalid("Base URL 必须使用 https://")
}

func joinUpstreamURL(base, path string) (string, error) {
	u, err := url.Parse(strings.TrimRight(base, "/"))
	if err != nil || u.Host == "" {
		return "", errors.New("invalid base url")
	}
	joined := strings.TrimRight(u.String(), "/") + "/" + strings.TrimLeft(path, "/")
	return joined, nil
}

// channelProbe 按渠道协议构造轻量探活请求：
// OpenAI/Custom 走 /models；Claude/Gemini 走各自 models 列表；Azure 用 1 token 补全。
func channelProbe(ch *model.Channel, key string) (*http.Request, error) {
	base := strings.TrimRight(strings.TrimSpace(ch.BaseURL), "/")
	switch ch.Type {
	case model.ChannelTypeClaude:
		if base == "" {
			base = "https://api.anthropic.com"
		}
		target := base + "/v1/models"
		if strings.HasSuffix(base, "/v1") {
			target = base + "/models"
		}
		req, err := http.NewRequest(http.MethodGet, target, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("x-api-key", key)
		req.Header.Set("anthropic-version", "2023-06-01")
		return req, nil
	case model.ChannelTypeGemini:
		if base == "" {
			base = "https://generativelanguage.googleapis.com"
		}
		if !strings.HasSuffix(base, "/v1beta") && !strings.HasSuffix(base, "/v1") {
			base += "/v1beta"
		}
		req, err := http.NewRequest(http.MethodGet, base+"/models", nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("x-goog-api-key", key)
		return req, nil
	case model.ChannelTypeAzure:
		if base == "" {
			return nil, errors.New("empty azure base url")
		}
		if !strings.HasSuffix(base, "/openai/v1") {
			base += "/openai/v1"
		}
		probeModel := strings.TrimSpace(ch.TestModel)
		if probeModel == "" && len(ch.Models) > 0 {
			probeModel = ch.Models[0]
		}
		if probeModel == "" {
			probeModel = "gpt-4o"
		}
		body := fmt.Sprintf(`{"model":%q,"messages":[{"role":"user","content":"ping"}],"max_tokens":1}`, probeModel)
		req, err := http.NewRequest(http.MethodPost, base+"/chat/completions", strings.NewReader(body))
		if err != nil {
			return nil, err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("api-key", key)
		return req, nil
	default:
		target, err := joinUpstreamURL(ch.BaseURL, "/models")
		if err != nil {
			return nil, err
		}
		req, err := http.NewRequest(http.MethodGet, target, nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Authorization", "Bearer "+key)
		return req, nil
	}
}

// channelChatProbe 用于不提供 /models 的 OpenAI 兼容上游：发一条 1 token 的补全请求。
func channelChatProbe(ch *model.Channel, key string) (*http.Request, error) {
	probeModel := strings.TrimSpace(ch.TestModel)
	if probeModel == "" && len(ch.Models) > 0 {
		probeModel = ch.Models[0]
	}
	if probeModel == "" {
		probeModel = "gpt-4o"
	}
	if mapped := ch.ModelMapping.StringMap()[probeModel]; mapped != "" {
		probeModel = mapped
	}
	target, err := joinUpstreamURL(ch.BaseURL, "/chat/completions")
	if err != nil {
		return nil, err
	}
	body := fmt.Sprintf(`{"model":%q,"messages":[{"role":"user","content":"ping"}],"max_tokens":1}`, probeModel)
	req, err := http.NewRequest(http.MethodPost, target, strings.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+key)
	return req, nil
}

func uniqueStrings(values []string) []string {
	seen := make(map[string]bool, len(values))
	out := make([]string, 0, len(values))
	for _, v := range values {
		v = strings.TrimSpace(v)
		if v == "" || seen[v] {
			continue
		}
		seen[v] = true
		out = append(out, v)
	}
	return out
}
