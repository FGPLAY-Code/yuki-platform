package service

import (
	"context"
	"errors"
	"net/netip"
	"strings"
	"time"

	"gorm.io/gorm"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/common/crypto"
	"yuki-platform/internal/model"
)

// CreateTokenInput 创建下游 API Key。
type CreateTokenInput struct {
	Name           string     `json:"name"`
	UnlimitedQuota bool       `json:"unlimitedQuota"`
	RemainQuota    int64      `json:"remainQuota"`
	ModelLimits    []string   `json:"modelLimits"`
	IPLimits       []string   `json:"ipLimits"`
	ExpiredAt      *time.Time `json:"expiredAt"`
}

// UpdateTokenInput 更新 API Key；nil 表示不修改。
type UpdateTokenInput struct {
	Name           *string    `json:"name"`
	Status         *int       `json:"status"`
	UnlimitedQuota *bool      `json:"unlimitedQuota"`
	RemainQuota    *int64     `json:"remainQuota"`
	ModelLimits    *[]string  `json:"modelLimits"`
	IPLimits       *[]string  `json:"ipLimits"`
	ExpiredAt      *time.Time `json:"expiredAt"`
	ClearExpiry    bool       `json:"clearExpiry"`
}

// apiKeyCache 是 60s 鉴权缓存的载荷。
type apiKeyCache struct {
	TokenID        uint64     `json:"tokenId"`
	UserID         uint64     `json:"userId"`
	KeyHash        string     `json:"keyHash"`
	KeyPrefix      string     `json:"keyPrefix"`
	Username       string     `json:"username"`
	Role           int        `json:"role"`
	Group          string     `json:"group"`
	UserStatus     int        `json:"userStatus"`
	TokenStatus    int        `json:"tokenStatus"`
	UnlimitedQuota bool       `json:"unlimitedQuota"`
	RemainQuota    int64      `json:"remainQuota"`
	ModelLimits    []string   `json:"modelLimits"`
	IPLimits       []string   `json:"ipLimits"`
	ExpiredAt      *time.Time `json:"expiredAt"`
}

// CreateToken 生成密钥，明文仅此一次返回。
func (s *Service) CreateToken(ctx context.Context, userID uint64, in CreateTokenInput) (string, *model.Token, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" || len(name) > 64 {
		return "", nil, apperr.Invalid("密钥名称需为 1–64 个字符")
	}
	if !in.UnlimitedQuota && in.RemainQuota <= 0 {
		return "", nil, apperr.Invalid("限额密钥必须设置大于 0 的额度")
	}
	if err := validateIPLimits(in.IPLimits); err != nil {
		return "", nil, err
	}

	fullKey, prefix, err := crypto.GenerateAPIKey()
	if err != nil {
		return "", nil, apperr.Internal(err)
	}

	token := &model.Token{
		UserID:         userID,
		Name:           name,
		KeyHash:        crypto.HashSHA256(fullKey),
		KeyPrefix:      prefix,
		RemainQuota:    in.RemainQuota,
		UnlimitedQuota: in.UnlimitedQuota,
		ModelLimits:    model.JSONFromStrings(in.ModelLimits),
		IPLimits:       model.JSONFromStrings(in.IPLimits),
		ExpiredAt:      in.ExpiredAt,
		Status:         model.TokenStatusActive,
	}
	if in.UnlimitedQuota {
		token.RemainQuota = 0
	}
	if err := s.DB.WithContext(ctx).Create(token).Error; err != nil {
		return "", nil, apperr.Internal(err)
	}
	return fullKey, token, nil
}

func (s *Service) ListTokens(ctx context.Context, userID uint64) ([]model.Token, error) {
	var rows []model.Token
	if err := s.DB.WithContext(ctx).Where("user_id = ?", userID).Order("id DESC").Find(&rows).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	return rows, nil
}

func (s *Service) UpdateToken(ctx context.Context, userID, tokenID uint64, in UpdateTokenInput) (*model.Token, error) {
	var token model.Token
	if err := s.DB.WithContext(ctx).Where("id = ? AND user_id = ?", tokenID, userID).First(&token).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, apperr.NotFound("密钥不存在")
		}
		return nil, apperr.Internal(err)
	}

	updates := map[string]any{}
	if in.Name != nil {
		name := strings.TrimSpace(*in.Name)
		if name == "" || len(name) > 64 {
			return nil, apperr.Invalid("密钥名称需为 1–64 个字符")
		}
		updates["name"] = name
	}
	if in.Status != nil {
		if *in.Status != model.TokenStatusActive && *in.Status != model.TokenStatusDisabled {
			return nil, apperr.Invalid("非法状态")
		}
		updates["status"] = *in.Status
	}
	unlimitedNow := in.UnlimitedQuota != nil && *in.UnlimitedQuota
	if in.UnlimitedQuota != nil {
		updates["unlimited_quota"] = *in.UnlimitedQuota
	}
	if unlimitedNow {
		updates["remain_quota"] = 0
	} else if in.RemainQuota != nil {
		if *in.RemainQuota < 0 {
			return nil, apperr.Invalid("额度不能为负数")
		}
		updates["remain_quota"] = *in.RemainQuota
	}
	if in.ModelLimits != nil {
		updates["model_limits"] = model.JSONFromStrings(*in.ModelLimits)
	}
	if in.IPLimits != nil {
		if err := validateIPLimits(*in.IPLimits); err != nil {
			return nil, err
		}
		updates["ip_limits"] = model.JSONFromStrings(*in.IPLimits)
	}
	if in.ClearExpiry {
		updates["expired_at"] = nil
	} else if in.ExpiredAt != nil {
		updates["expired_at"] = *in.ExpiredAt
	}

	if len(updates) > 0 {
		if err := s.DB.WithContext(ctx).Model(&model.Token{}).Where("id = ?", tokenID).Updates(updates).Error; err != nil {
			return nil, apperr.Internal(err)
		}
	}
	s.Store.InvalidateToken(ctx, token.KeyHash)
	return s.getToken(ctx, userID, tokenID)
}

func (s *Service) DeleteToken(ctx context.Context, userID, tokenID uint64) error {
	var token model.Token
	if err := s.DB.WithContext(ctx).Where("id = ? AND user_id = ?", tokenID, userID).First(&token).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return apperr.NotFound("密钥不存在")
		}
		return apperr.Internal(err)
	}
	if err := s.DB.WithContext(ctx).Delete(&model.Token{}, token.ID).Error; err != nil {
		return apperr.Internal(err)
	}
	s.Store.InvalidateToken(ctx, token.KeyHash)
	return nil
}

func (s *Service) getToken(ctx context.Context, userID, tokenID uint64) (*model.Token, error) {
	var token model.Token
	if err := s.DB.WithContext(ctx).Where("id = ? AND user_id = ?", tokenID, userID).First(&token).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	return &token, nil
}

// AuthenticateAPIKey 校验数据面密钥，返回用户与密钥快照。
func (s *Service) AuthenticateAPIKey(ctx context.Context, rawKey, ip string) (*apiKeyCache, error) {
	rawKey = strings.TrimSpace(rawKey)
	if rawKey == "" {
		return nil, apperr.E(401, apperr.CodeInvalidAPIKey, "缺少 API Key")
	}
	hash := crypto.HashSHA256(rawKey)
	cacheKey := s.Store.TokenKey(hash)

	var auth apiKeyCache
	hit := s.Store.GetJSON(ctx, cacheKey, &auth)
	if !hit {
		var token model.Token
		if err := s.DB.WithContext(ctx).Where("key_hash = ?", hash).First(&token).Error; err != nil {
			return nil, apperr.E(401, apperr.CodeInvalidAPIKey, "API Key 无效")
		}
		if !crypto.SecureCompare(token.KeyHash, hash) {
			return nil, apperr.E(401, apperr.CodeInvalidAPIKey, "API Key 无效")
		}
		var user model.User
		if err := s.DB.WithContext(ctx).First(&user, token.UserID).Error; err != nil {
			return nil, apperr.E(401, apperr.CodeInvalidAPIKey, "API Key 无效")
		}
		auth = apiKeyCache{
			TokenID: token.ID, UserID: token.UserID, KeyHash: token.KeyHash,
			KeyPrefix: token.KeyPrefix,
			Username:  user.Username, Role: user.Role, Group: user.Group,
			UserStatus: user.Status, TokenStatus: token.Status,
			UnlimitedQuota: token.UnlimitedQuota, RemainQuota: token.RemainQuota,
			ModelLimits: token.ModelLimits.StringSlice(),
			IPLimits:    token.IPLimits.StringSlice(),
			ExpiredAt:   token.ExpiredAt,
		}
		_ = s.Store.SetJSON(ctx, cacheKey, auth, time.Minute)
	}

	if auth.UserStatus != model.UserStatusActive || s.Store.IsBlocked(ctx, auth.UserID) {
		return nil, apperr.Forbidden("账号已被禁用或封禁")
	}
	if auth.TokenStatus != model.TokenStatusActive {
		return nil, apperr.E(401, apperr.CodeInvalidAPIKey, "API Key 已被禁用")
	}
	if auth.ExpiredAt != nil && time.Now().After(*auth.ExpiredAt) {
		s.markTokenStatus(ctx, auth.TokenID, model.TokenStatusExpired)
		return nil, apperr.E(401, apperr.CodeTokenExpired, "API Key 已过期")
	}
	if !auth.UnlimitedQuota && auth.RemainQuota <= 0 {
		return nil, apperr.Quota("该 API Key 的额度已用尽")
	}
	if !ipAllowed(auth.IPLimits, ip) {
		return nil, apperr.E(403, apperr.CodeForbidden, "来源 IP 不在白名单")
	}

	if s.Store.MarkLastUsed(ctx, auth.TokenID) {
		now := time.Now().UTC()
		go func() {
			_ = s.DB.Model(&model.Token{}).Where("id = ?", auth.TokenID).Update("last_used_at", now).Error
		}()
	}
	return &auth, nil
}

func (s *Service) markTokenStatus(ctx context.Context, tokenID uint64, status int) {
	_ = s.DB.WithContext(ctx).Model(&model.Token{}).Where("id = ?", tokenID).Update("status", status).Error
}

// AllowsModel 判断密钥白名单；nil 表示不限。
func (a *apiKeyCache) AllowsModel(name string) bool {
	if len(a.ModelLimits) == 0 {
		return true
	}
	for _, m := range a.ModelLimits {
		if m == name {
			return true
		}
	}
	return false
}

func ipAllowed(limits []string, clientIP string) bool {
	if len(limits) == 0 {
		return true
	}
	addr, err := netip.ParseAddr(strings.TrimSpace(clientIP))
	if err != nil {
		return false
	}
	addr = addr.Unmap()
	for _, raw := range limits {
		raw = strings.TrimSpace(raw)
		if prefix, err := netip.ParsePrefix(raw); err == nil {
			if prefix.Contains(addr) {
				return true
			}
			continue
		}
		if allowed, err := netip.ParseAddr(raw); err == nil && allowed.Unmap() == addr {
			return true
		}
	}
	return false
}

func validateIPLimits(limits []string) error {
	for _, raw := range limits {
		raw = strings.TrimSpace(raw)
		if raw == "" {
			continue
		}
		if _, err := netip.ParsePrefix(raw); err == nil {
			continue
		}
		if _, err := netip.ParseAddr(raw); err == nil {
			continue
		}
		return apperr.Invalid("IP 限制格式不正确：" + raw)
	}
	return nil
}
