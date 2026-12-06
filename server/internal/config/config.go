package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"gopkg.in/yaml.v3"
)

// Config 是服务运行期的全部配置。环境变量优先于 YAML，敏感项只走环境变量。
type Config struct {
	Env  string `yaml:"env"`
	Port int    `yaml:"port"`

	DatabaseURL string `yaml:"database_url"`
	RedisURL    string `yaml:"redis_url"`

	MasterKey         string `yaml:"-"`
	MasterKeyPrevious string `yaml:"-"`
	JWTPrivateKey     string `yaml:"-"`
	JWTPublicKey      string `yaml:"-"`
	// JWTPreviousPublicKey 用于密钥轮换：签发始终使用当前私钥，
	// 校验时按 token 头部 kid 兼容上一把公钥，旧 access token 可平滑过期。
	JWTPreviousPublicKey string   `yaml:"-"`
	CORSOrigins          []string `yaml:"cors_origins"`

	AutoMigrate           bool  `yaml:"auto_migrate"`
	AllowInsecureUpstream bool  `yaml:"allow_insecure_upstream"`
	QuotaPerUnit          int64 `yaml:"quota_per_unit"`
	DefaultMaxTokens      int   `yaml:"default_max_tokens"`
	RetryTimes            int   `yaml:"retry_times"`
	LogRetentionDays      int   `yaml:"log_retention_days"`
	HealthCheckMinutes    int   `yaml:"health_check_minutes"`
	// ModelProbeMinutes 是模型级连通性巡检周期（已上架/暂停服务的模型）。
	ModelProbeMinutes int `yaml:"model_probe_minutes"`
	// PlanModel 是 Tide Plan 免费额度覆盖的模型；留空表示关闭每日免费额度。
	PlanModel string `yaml:"plan_model"`
	// PlanDailyTokens 是每个用户每天在该模型上可免费使用的 token 数。
	PlanDailyTokens int64 `yaml:"plan_daily_tokens"`
	ShutdownSeconds int   `yaml:"shutdown_seconds"`
	MetricsPort     int   `yaml:"metrics_port"`

	RegisterEnabled   bool  `yaml:"register_enabled"`
	RegisterGiftQuota int64 `yaml:"register_gift_quota"`
	// MaxConcurrencyUser 是单用户同时在途请求数上限；0 表示不限制。
	MaxConcurrencyUser int `yaml:"max_concurrency_user"`
	// TrustedProxies 是允许携带 X-Forwarded-For 的反代地址/网段。
	// 默认只信任本机（Caddy）；Docker Compose 里 nginx 在桥接网段，需要在部署时放开。
	TrustedProxies []string `yaml:"trusted_proxies"`
	// RateLimitIP 用于登录/注册/兑换等未认证入口的防刷。
	RateLimitIP string `yaml:"rate_limit_ip"`

	InitRootUsername string `yaml:"-"`
	InitRootEmail    string `yaml:"-"`
	InitRootPassword string `yaml:"-"`
}

func defaults() *Config {
	return &Config{
		Env:                   "dev",
		Port:                  8080,
		DatabaseURL:           "postgres://postgres:postgres@127.0.0.1:5432/yuki?sslmode=disable",
		RedisURL:              "redis://127.0.0.1:6379/0",
		CORSOrigins:           []string{"http://localhost:5173", "http://127.0.0.1:5173"},
		AutoMigrate:           true,
		AllowInsecureUpstream: true,
		QuotaPerUnit:          500_000,
		DefaultMaxTokens:      2048,
		RetryTimes:            3,
		LogRetentionDays:      90,
		HealthCheckMinutes:    5,
		ModelProbeMinutes:     60,
		PlanModel:             "Qwen3.8 27B",
		PlanDailyTokens:       300_000,
		ShutdownSeconds:       30,
		MetricsPort:           9090,
		RegisterEnabled:       true,
		RegisterGiftQuota:     500_000,
		MaxConcurrencyUser:    2,
		TrustedProxies:        []string{"127.0.0.1", "::1"},
		RateLimitIP:           "20/min",
		InitRootUsername:      "root",
	}
}

// Load 读取可选 YAML（CONFIG_FILE），再用环境变量覆盖。
func Load() (*Config, error) {
	cfg := defaults()

	if file := os.Getenv("CONFIG_FILE"); file != "" {
		data, err := os.ReadFile(file)
		if err != nil {
			return nil, fmt.Errorf("read config file: %w", err)
		}
		if err := yaml.Unmarshal(data, cfg); err != nil {
			return nil, fmt.Errorf("parse config file: %w", err)
		}
	}

	applyEnv(cfg)

	if cfg.Port <= 0 || cfg.Port > 65535 {
		return nil, fmt.Errorf("invalid SERVER_PORT: %d", cfg.Port)
	}
	if cfg.DatabaseURL == "" {
		return nil, fmt.Errorf("DATABASE_URL is required")
	}
	if cfg.RedisURL == "" {
		return nil, fmt.Errorf("REDIS_URL is required")
	}
	if cfg.QuotaPerUnit <= 0 {
		return nil, fmt.Errorf("QUOTA_PER_UNIT must be > 0")
	}
	return cfg, nil
}

// IsProduction 用于决定缺失密钥时是直接失败还是开发态临时生成。
func (c *Config) IsProduction() bool {
	return c.Env == "prod" || c.Env == "production"
}

func (c *Config) HealthCheckInterval() time.Duration {
	if c.HealthCheckMinutes <= 0 {
		return 5 * time.Minute
	}
	return time.Duration(c.HealthCheckMinutes) * time.Minute
}

// ModelProbeInterval 返回模型连通性巡检周期；<=0 时默认 1 小时。
func (c *Config) ModelProbeInterval() time.Duration {
	if c.ModelProbeMinutes <= 0 {
		return time.Hour
	}
	return time.Duration(c.ModelProbeMinutes) * time.Minute
}

func applyEnv(c *Config) {
	str := func(key string, dst *string) {
		if v := strings.TrimSpace(os.Getenv(key)); v != "" {
			*dst = v
		}
	}
	boolean := func(key string, dst *bool) {
		if v := os.Getenv(key); v != "" {
			if b, err := strconv.ParseBool(v); err == nil {
				*dst = b
			}
		}
	}
	integer := func(key string, dst *int) {
		if v := os.Getenv(key); v != "" {
			if n, err := strconv.Atoi(v); err == nil {
				*dst = n
			}
		}
	}
	integer64 := func(key string, dst *int64) {
		if v := os.Getenv(key); v != "" {
			if n, err := strconv.ParseInt(v, 10, 64); err == nil {
				*dst = n
			}
		}
	}

	str("APP_ENV", &c.Env)
	integer("SERVER_PORT", &c.Port)
	str("DATABASE_URL", &c.DatabaseURL)
	str("REDIS_URL", &c.RedisURL)
	str("MASTER_KEY", &c.MasterKey)
	str("MASTER_KEY_PREVIOUS", &c.MasterKeyPrevious)
	str("JWT_PRIVATE_KEY", &c.JWTPrivateKey)
	str("JWT_PUBLIC_KEY", &c.JWTPublicKey)
	str("JWT_PREVIOUS_PUBLIC_KEY", &c.JWTPreviousPublicKey)

	if v := os.Getenv("CORS_ORIGINS"); v != "" {
		parts := strings.Split(v, ",")
		origins := make([]string, 0, len(parts))
		for _, p := range parts {
			if p = strings.TrimSpace(p); p != "" {
				origins = append(origins, p)
			}
		}
		c.CORSOrigins = origins
	}

	boolean("AUTO_MIGRATE", &c.AutoMigrate)
	boolean("ALLOW_INSECURE_UPSTREAM", &c.AllowInsecureUpstream)
	integer64("QUOTA_PER_UNIT", &c.QuotaPerUnit)
	integer("DEFAULT_MAX_TOKENS", &c.DefaultMaxTokens)
	integer("RETRY_TIMES", &c.RetryTimes)
	integer("LOG_RETENTION_DAYS", &c.LogRetentionDays)
	integer("HEALTH_CHECK_MINUTES", &c.HealthCheckMinutes)
	integer("MODEL_PROBE_MINUTES", &c.ModelProbeMinutes)
	str("PLAN_MODEL", &c.PlanModel)
	integer64("PLAN_DAILY_TOKENS", &c.PlanDailyTokens)
	integer("SHUTDOWN_SECONDS", &c.ShutdownSeconds)
	integer("METRICS_PORT", &c.MetricsPort)

	boolean("REGISTER_ENABLED", &c.RegisterEnabled)
	integer64("REGISTER_GIFT_QUOTA", &c.RegisterGiftQuota)
	integer("MAX_CONCURRENCY_USER", &c.MaxConcurrencyUser)
	if v := strings.TrimSpace(os.Getenv("TRUSTED_PROXIES")); v != "" {
		parts := strings.Split(v, ",")
		proxies := make([]string, 0, len(parts))
		for _, p := range parts {
			if p = strings.TrimSpace(p); p != "" {
				proxies = append(proxies, p)
			}
		}
		if len(proxies) > 0 {
			c.TrustedProxies = proxies
		}
	}
	str("RATE_LIMIT_IP", &c.RateLimitIP)

	str("INIT_ROOT_USERNAME", &c.InitRootUsername)
	str("INIT_ROOT_EMAIL", &c.InitRootEmail)
	str("INIT_ROOT_PASSWORD", &c.InitRootPassword)
}
