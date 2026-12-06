package service

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"errors"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"github.com/google/uuid"
	"gorm.io/gorm"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/common/crypto"
	"yuki-platform/internal/config"
	"yuki-platform/internal/model"
	"yuki-platform/internal/store"
)

const (
	AccessTokenTTL  = 2 * time.Hour
	RefreshTokenTTL = 7 * 24 * time.Hour
	RefreshCookie   = "yuki_refresh"
)

// Service 聚合控制台与数据面共用的业务能力。
type Service struct {
	DB     *gorm.DB
	Store  *store.Store
	Cfg    *config.Config
	Cipher *crypto.Cipher
	Log    *slog.Logger
	Events *EventHub

	jwtPrivate     ed25519.PrivateKey
	jwtPublic      ed25519.PublicKey
	jwtPreviousPub ed25519.PublicKey
	jwtKid         string
	jwtPreviousKid string
	dummyHash      string

	pricingMu    sync.RWMutex
	pricingCache map[string]model.ModelPricing
	pricingAt    time.Time
}

// New 构造 Service；开发环境缺少 JWT 密钥时临时生成（重启后旧 token 失效）。
func New(db *gorm.DB, st *store.Store, cfg *config.Config, cipher *crypto.Cipher, log *slog.Logger) (*Service, error) {
	s := &Service{
		DB:           db,
		Store:        st,
		Cfg:          cfg,
		Cipher:       cipher,
		Log:          log,
		Events:       NewEventHub(),
		pricingCache: make(map[string]model.ModelPricing),
	}

	var priv ed25519.PrivateKey
	if strings.TrimSpace(cfg.JWTPrivateKey) == "" {
		if cfg.IsProduction() {
			return nil, errors.New("JWT_PRIVATE_KEY is required in production")
		}
		_, generated, err := ed25519.GenerateKey(rand.Reader)
		if err != nil {
			return nil, err
		}
		priv = generated
		log.Warn("JWT_PRIVATE_KEY is empty; using an ephemeral key (tokens will be invalid after restart)")
	} else {
		parsed, err := crypto.ParseEd25519Private(cfg.JWTPrivateKey)
		if err != nil {
			return nil, err
		}
		priv = parsed
	}
	s.jwtPrivate = priv
	s.jwtPublic = priv.Public().(ed25519.PublicKey)

	if strings.TrimSpace(cfg.JWTPublicKey) != "" {
		pub, err := crypto.ParseEd25519Public(cfg.JWTPublicKey)
		if err != nil {
			return nil, err
		}
		s.jwtPublic = pub
	}
	s.jwtKid = crypto.KeyID(s.jwtPublic)

	// 轮换期：旧公钥只用于校验，签发仍使用当前私钥。
	if strings.TrimSpace(cfg.JWTPreviousPublicKey) != "" {
		previous, err := crypto.ParseEd25519Public(cfg.JWTPreviousPublicKey)
		if err != nil {
			return nil, fmt.Errorf("parse JWT_PREVIOUS_PUBLIC_KEY: %w", err)
		}
		if crypto.KeyID(previous) == s.jwtKid {
			return nil, errors.New("JWT_PREVIOUS_PUBLIC_KEY must differ from the current public key")
		}
		s.jwtPreviousPub = previous
		s.jwtPreviousKid = crypto.KeyID(previous)
	}

	dummy, err := crypto.HashPassword("yuki-dummy-password")
	if err != nil {
		return nil, err
	}
	s.dummyHash = dummy

	return s, nil
}

// Bootstrap 在启动时补齐计价、站点配置与超管账号。
func (s *Service) Bootstrap(ctx context.Context) error {
	if err := s.seedPricing(); err != nil {
		return err
	}
	if err := s.seedSettings(); err != nil {
		return err
	}
	if err := s.seedRoot(); err != nil {
		return err
	}
	_ = ctx
	return nil
}

func (s *Service) seedPricing() error {
	var count int64
	if err := s.DB.Model(&model.ModelPricing{}).Count(&count).Error; err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	rows := []model.ModelPricing{
		// 按 1 USD = 7.2 CNY 折算：modelRatio = CNY 输入价 / 14.4，completionRatio = 输出价 / 输入价。
		{ModelName: "Qwen3.8 27B Cloud", ModelRatio: 0.0833, CompletionRatio: 4.1667, Enabled: true},
		{ModelName: "openai/gpt-oss-20b", ModelRatio: 0.0104, CompletionRatio: 4, Enabled: true},
		{ModelName: "openai/gpt-oss-120b", ModelRatio: 0.0278, CompletionRatio: 2.5, Enabled: true},
		// HCN Sec 公益网关：价格按人民币目录价折算；上游现金成本为 0。
		{ModelName: "DeepSeek-V4.1-Flash", ModelRatio: 0.0868, CompletionRatio: 4, Enabled: true},
		{ModelName: "glm-5.3", ModelRatio: 0.2778, CompletionRatio: 5, Enabled: true},
		{ModelName: "glm-5.3-flash", ModelRatio: 0.0694, CompletionRatio: 3, Enabled: true},
		{ModelName: "kimi-k3", ModelRatio: 1.3889, CompletionRatio: 3.75, Enabled: true},
		{ModelName: "kimi-k3.1-pro", ModelRatio: 0.8333, CompletionRatio: 5, Enabled: true},
		{ModelName: "MiniMax-M3.1-Flash", ModelRatio: 0.0694, CompletionRatio: 4, Enabled: true},
		{ModelName: "Qwen3-Embedding-8B", ModelRatio: 0, CompletionRatio: 0, Enabled: true},
		{ModelName: "Qwen3.6-35B-A3B", ModelRatio: 0.0694, CompletionRatio: 5, Enabled: true},
		{ModelName: "Qwen3.8 27B US", ModelRatio: 0.1736, CompletionRatio: 4, Enabled: true},
		{ModelName: "Qwen3.8 27B", ModelRatio: 0.1736, CompletionRatio: 4, Enabled: true},
		{ModelName: "Qwen3.8-Flash-Next", ModelRatio: 0.0694, CompletionRatio: 3, Enabled: true},
		{ModelName: "sensenova-6.8-flash", ModelRatio: 0.1389, CompletionRatio: 4, Enabled: true},
		{ModelName: "sensenova-6.8-flash-lite", ModelRatio: 0.0347, CompletionRatio: 5, Enabled: true},
		{ModelName: "spark-x2.5", ModelRatio: 0.1042, CompletionRatio: 4, Enabled: true},
		{ModelName: "step-5", ModelRatio: 0.4514, CompletionRatio: 2.7692, Enabled: true},
		{ModelName: "step-5-preview", ModelRatio: 0.4514, CompletionRatio: 2.7692, Enabled: true},
	}
	// Select("*") 强制写入 0 值倍率，避免 GORM 套用数据库默认 1。
	// 当前两个上游都是零现金成本（公益网关 / 免费代理），成本价按 0 初始化；
	// 后续接入付费渠道时在计价管理里改成真实进货价即可。
	costFree, costCompletion := 0.0, 1.0
	for i := range rows {
		rows[i].CostModelRatio = &costFree
		rows[i].CostCompletionRatio = &costCompletion
	}
	return s.DB.Select("*").Create(&rows).Error
}

func (s *Service) seedSettings() error {
	defaults := map[string]string{
		"register_enabled":     strconv.FormatBool(s.Cfg.RegisterEnabled),
		"register_gift_quota":  strconv.FormatInt(s.Cfg.RegisterGiftQuota, 10),
		"concurrency_user":     strconv.Itoa(s.Cfg.MaxConcurrencyUser),
		"rate_limit_ip":        s.Cfg.RateLimitIP,
		"retry_times":          strconv.Itoa(s.Cfg.RetryTimes),
		"site_name":            "Yuki Platform",
		"announcement":         "",
		"maintenance_mode":     "false",
		"audit_retention_days": "180",
	}
	for k, v := range defaults {
		res := s.DB.Where("key = ?", k).FirstOrCreate(&model.Setting{Key: k, Value: v})
		if res.Error != nil {
			return res.Error
		}
	}
	return nil
}

func (s *Service) seedRoot() error {
	username := strings.TrimSpace(s.Cfg.InitRootUsername)
	if username == "" {
		username = "root"
	}
	if strings.TrimSpace(s.Cfg.InitRootPassword) == "" {
		s.Log.Info("INIT_ROOT_PASSWORD is empty; skip root seeding")
		return nil
	}
	var count int64
	if err := s.DB.Model(&model.User{}).Where("username = ?", username).Count(&count).Error; err != nil {
		return err
	}
	if count > 0 {
		return nil
	}
	hash, err := crypto.HashPassword(s.Cfg.InitRootPassword)
	if err != nil {
		return err
	}
	user := model.User{
		Username:     username,
		PasswordHash: hash,
		Role:         model.RoleSuperAdmin,
		Status:       model.UserStatusActive,
		Group:        "default",
	}
	if email := strings.TrimSpace(s.Cfg.InitRootEmail); email != "" {
		email = strings.ToLower(email)
		user.Email = &email
	}
	if err := s.DB.Create(&user).Error; err != nil {
		return fmt.Errorf("create root user: %w", err)
	}
	s.Log.Info("root admin created", "username", username)
	return nil
}

// ── 站点配置 ─────────────────────────────────────────────

func (s *Service) Setting(ctx context.Context, key, fallback string) string {
	var setting model.Setting
	err := s.DB.WithContext(ctx).Where("key = ?", key).First(&setting).Error
	if err != nil {
		return fallback
	}
	return setting.Value
}

func (s *Service) SettingBool(ctx context.Context, key string, fallback bool) bool {
	v, err := strconv.ParseBool(s.Setting(ctx, key, strconv.FormatBool(fallback)))
	if err != nil {
		return fallback
	}
	return v
}

func (s *Service) SettingInt64(ctx context.Context, key string, fallback int64) int64 {
	v, err := strconv.ParseInt(s.Setting(ctx, key, strconv.FormatInt(fallback, 10)), 10, 64)
	if err != nil {
		return fallback
	}
	return v
}

// AllSettings 返回管理端的配置 KV。
func (s *Service) AllSettings(ctx context.Context) (map[string]string, error) {
	var rows []model.Setting
	if err := s.DB.WithContext(ctx).Find(&rows).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	out := make(map[string]string, len(rows))
	for _, row := range rows {
		out[row.Key] = row.Value
	}
	return out, nil
}

// UpdateSettings 写入站点配置，返回变更摘要供审计。
func (s *Service) UpdateSettings(ctx context.Context, admin *model.User, updates map[string]string, ip string) error {
	if admin.Role < model.RoleSuperAdmin {
		return apperr.Forbidden("仅超级管理员可修改站点设置")
	}
	allowed := map[string]bool{
		"register_enabled": true, "register_gift_quota": true,
		"rate_limit_ip": true, "concurrency_user": true, "retry_times": true,
		"site_name": true, "announcement": true, "maintenance_mode": true,
		"audit_retention_days": true,
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		for k, v := range updates {
			if !allowed[k] {
				continue
			}
			if err := tx.Where("key = ?", k).
				Assign(model.Setting{Value: v}).
				FirstOrCreate(&model.Setting{Key: k}).Error; err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return apperr.Internal(err)
	}
	s.Audit(ctx, admin, "更新站点设置", "settings", fmt.Sprintf("%d 项变更", len(updates)), ip)
	return nil
}

// ── 审计 ─────────────────────────────────────────────────

func (s *Service) Audit(ctx context.Context, actor *model.User, action, target, detail, ip string) {
	entry := model.AuditLog{
		Action: action, Target: target, Detail: detail, IP: ip,
	}
	if actor != nil {
		entry.ActorID = actor.ID
		entry.ActorName = actor.Username
	}
	if err := s.DB.WithContext(ctx).Create(&entry).Error; err != nil {
		s.Log.Error("write audit log failed", "err", err, "action", action)
	}
}

// ── JWT ──────────────────────────────────────────────────

// Claims 是控制台 JWT 的负载。
type Claims struct {
	UserID uint64 `json:"uid"`
	Role   int    `json:"role"`
	Type   string `json:"typ"`
	jwt.RegisteredClaims
}

func (s *Service) newRequestID() string {
	return uuid.NewString()
}
