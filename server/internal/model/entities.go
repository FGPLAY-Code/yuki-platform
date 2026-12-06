package model

import (
	"time"

	"github.com/lib/pq"
)

// 角色
const (
	RoleUser       = 1
	RoleAdmin      = 10
	RoleSuperAdmin = 100
)

// 用户状态
const (
	UserStatusActive   = 1
	UserStatusDisabled = 2
	UserStatusBanned   = 3
)

// Token 状态
const (
	TokenStatusActive    = 1
	TokenStatusDisabled  = 2
	TokenStatusExhausted = 3
	TokenStatusExpired   = 4
)

// 渠道状态
const (
	ChannelStatusEnabled  = 1
	ChannelStatusDisabled = 2
	ChannelStatusAutoBan  = 3
)

// 渠道协议类型
const (
	ChannelTypeOpenAI    = 1
	ChannelTypeAzure     = 2
	ChannelTypeClaude    = 3
	ChannelTypeGemini    = 4
	ChannelTypeResponses = 5
	ChannelTypeCustom    = 8
)

// 流水类型
const (
	LogTypeRecharge = 1
	LogTypeConsume  = 2
	LogTypeAdmin    = 3
	LogTypeSystem   = 4
)

// 流水状态（消费流水）
const (
	LogStatusSuccess = 1
	LogStatusError   = 2
)

// 兑换码状态
const (
	RedemptionUnused = 1
	RedemptionUsed   = 2
	RedemptionVoid   = 3
)

// User 控制台账号与额度主体。
type User struct {
	ID           uint64     `gorm:"primaryKey" json:"id"`
	Username     string     `gorm:"size:64;uniqueIndex;not null" json:"username"`
	PasswordHash string     `gorm:"size:255;not null" json:"-"`
	Email        *string    `gorm:"size:128;uniqueIndex" json:"email,omitempty"`
	Role         int        `gorm:"not null;default:1;index" json:"role"`
	Status       int        `gorm:"not null;default:1" json:"status"`
	Quota        int64      `gorm:"not null;default:0" json:"quota"`
	UsedQuota    int64      `gorm:"not null;default:0" json:"usedQuota"`
	RequestCount int64      `gorm:"not null;default:0" json:"requestCount"`
	Group        string     `gorm:"size:32;not null;default:default;index" json:"group"`
	AffCode      *string    `gorm:"size:32;uniqueIndex" json:"affCode,omitempty"`
	CreatedAt    time.Time  `json:"createdAt"`
	UpdatedAt    time.Time  `json:"updatedAt"`
	LastLoginAt  *time.Time `json:"lastLoginAt,omitempty"`
}

// Token 下游 API Key，只保存 SHA-256 摘要。
type Token struct {
	ID             uint64     `gorm:"primaryKey" json:"id"`
	UserID         uint64     `gorm:"not null;index" json:"userId"`
	Name           string     `gorm:"size:64;not null" json:"name"`
	KeyHash        string     `gorm:"size:64;uniqueIndex;not null" json:"-"`
	KeyPrefix      string     `gorm:"size:16;not null" json:"keyPrefix"`
	RemainQuota    int64      `gorm:"not null;default:0" json:"remainQuota"`
	UnlimitedQuota bool       `gorm:"not null;default:false" json:"unlimitedQuota"`
	UsedQuota      int64      `gorm:"not null;default:0" json:"usedQuota"`
	ModelLimits    JSON       `gorm:"type:jsonb" json:"modelLimits"`
	IPLimits       JSON       `gorm:"type:jsonb" json:"ipLimits"`
	ExpiredAt      *time.Time `json:"expiredAt,omitempty"`
	Status         int        `gorm:"not null;default:1" json:"status"`
	LastUsedAt     *time.Time `json:"lastUsedAt,omitempty"`
	CreatedAt      time.Time  `json:"createdAt"`
	UpdatedAt      time.Time  `json:"updatedAt"`
}

// Channel 上游渠道；密钥以 AES-256-GCM 密文保存。
type Channel struct {
	ID           uint64         `gorm:"primaryKey" json:"id"`
	Type         int            `gorm:"not null" json:"type"`
	Name         string         `gorm:"size:64;not null" json:"name"`
	BaseURL      string         `gorm:"size:255;not null" json:"baseUrl"`
	APIKeyEnc    []byte         `gorm:"type:bytea;not null" json:"-"`
	Models       pq.StringArray `gorm:"type:text[];not null" json:"models"`
	ModelMapping JSON           `gorm:"type:jsonb" json:"modelMapping"`
	Groups       pq.StringArray `gorm:"type:text[];not null;default:'{default}'" json:"groups"`
	Weight       int            `gorm:"not null;default:10" json:"weight"`
	Priority     int            `gorm:"not null;default:0" json:"priority"`
	Status       int            `gorm:"not null;default:1;index" json:"status"`
	TestModel    string         `gorm:"size:64" json:"testModel"`
	AutoBan      bool           `gorm:"not null;default:true" json:"autoBan"`
	FailCount    int            `gorm:"not null;default:0" json:"failCount"`
	LastFailAt   *time.Time     `json:"lastFailAt,omitempty"`
	LastTestAt   *time.Time     `json:"lastTestAt,omitempty"`
	CreatedAt    time.Time      `json:"createdAt"`
	UpdatedAt    time.Time      `json:"updatedAt"`
}

// Ability 是 group × model → channel 的路由索引。
// Priority 为 0 时继承渠道优先级；非 0 时按模型覆盖，用于同一模型的多渠道降级顺序。
type Ability struct {
	Group     string `gorm:"primaryKey;size:32" json:"group"`
	Model     string `gorm:"primaryKey;size:64" json:"model"`
	ChannelID uint64 `gorm:"primaryKey" json:"channelId"`
	Enabled   bool   `gorm:"not null;default:true" json:"enabled"`
	Priority  int    `gorm:"not null;default:0" json:"priority"`
}

// PlanDailyUsage 记录用户每天在 Tide Plan 免费模型上的 token 用量。
type PlanDailyUsage struct {
	ID          uint64    `gorm:"primaryKey" json:"id"`
	UserID      uint64    `gorm:"not null;uniqueIndex:idx_plan_daily_user_day_model" json:"userId"`
	Day         time.Time `gorm:"type:date;not null;uniqueIndex:idx_plan_daily_user_day_model" json:"day"`
	ModelName   string    `gorm:"size:64;not null;uniqueIndex:idx_plan_daily_user_day_model" json:"modelName"`
	TokensUsed  int64     `gorm:"not null;default:0" json:"tokensUsed"`
	TokensLimit int64     `gorm:"not null" json:"tokensLimit"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

// Redemption 兑换码（只存哈希），同时记录生成批次用于管理。
type Redemption struct {
	ID         uint64     `gorm:"primaryKey" json:"id"`
	CodeHash   string     `gorm:"size:64;uniqueIndex;not null" json:"-"`
	Quota      int64      `gorm:"not null" json:"quota"`
	Status     int        `gorm:"not null;default:1;index" json:"status"`
	UserID     *uint64    `gorm:"index" json:"userId,omitempty"`
	CreatedBy  *uint64    `json:"createdBy,omitempty"`
	BatchNo    string     `gorm:"size:32;index" json:"batchNo"`
	Note       string     `gorm:"size:255" json:"note"`
	ExpiresAt  *time.Time `json:"expiresAt,omitempty"`
	RedeemedAt *time.Time `json:"redeemedAt,omitempty"`
	CreatedAt  time.Time  `json:"createdAt"`
}

// Log 控制台与计费流水（只增不改）。
type Log struct {
	ID               uint64 `gorm:"primaryKey" json:"id"`
	Type             int    `gorm:"not null;index" json:"type"`
	UserID           uint64 `gorm:"index" json:"userId"`
	TokenID          uint64 `gorm:"index" json:"tokenId"`
	ChannelID        uint64 `json:"channelId"`
	ModelName        string `gorm:"size:64" json:"modelName"`
	PromptTokens     int    `json:"promptTokens"`
	CompletionTokens int    `json:"completionTokens"`
	Quota            int64  `json:"quota"`
	// CostQuota 是本次请求的上游成本（quota 单位）；未配置成本价时为 NULL。
	CostQuota *int64    `json:"-"`
	Content   string    `gorm:"type:text" json:"content"`
	RequestID string    `gorm:"size:36;index" json:"requestId"`
	IP        string    `gorm:"size:64" json:"ip"`
	Status    int       `gorm:"not null;default:1" json:"status"`
	LatencyMs int       `json:"latencyMs"`
	CreatedAt time.Time `gorm:"index" json:"createdAt"`

	// 以下字段由控制台查询时 JOIN 填充，不落库。
	TokenName   string `gorm:"->;-:migration" json:"tokenName,omitempty"`
	ChannelName string `gorm:"->;-:migration" json:"channelName,omitempty"`
	UserName    string `gorm:"->;-:migration" json:"userName,omitempty"`
}

// 模型服务状态：仅后台与底层使用，不直接展示给终端用户。
const (
	ModelStatusActive    = 1 // 已上架
	ModelStatusSuspended = 2 // 暂停服务（广场显示“维护中”）
	ModelStatusDelisted  = 3 // 已下架（不服务、不展示、不探测）
)

// ModelPricing 模型计价：prompt_tokens × model_ratio + completion × ratio × completion_ratio。
type ModelPricing struct {
	ModelName       string  `gorm:"primaryKey;size:64" json:"modelName"`
	ModelRatio      float64 `gorm:"type:numeric(10,4);not null;default:1" json:"modelRatio"`
	CompletionRatio float64 `gorm:"type:numeric(10,4);not null;default:1" json:"completionRatio"`
	QuotaPerCall    int64   `gorm:"not null;default:0" json:"quotaPerCall"`
	Enabled         bool    `gorm:"not null;default:true" json:"enabled"`
	// Status 是模型服务状态；json:"-" 保证状态细节不会出现在公开定价接口。
	Status int `gorm:"not null;default:1" json:"-"`
	// ServiceStatus 只用于公开接口：active / maintenance。
	ServiceStatus string `gorm:"-" json:"serviceStatus,omitempty"`
	// 上游成本价，与售价同口径（quota per token）。0 表示上游免费；NULL 表示成本未知。
	// 只允许出现在管理端 DTO 里，公开定价响应绝不能带出。
	CostModelRatio      *float64  `gorm:"type:numeric(10,4)" json:"-"`
	CostCompletionRatio *float64  `gorm:"type:numeric(10,4)" json:"-"`
	UpdatedAt           time.Time `json:"updatedAt"`
}

// Setting 站点配置 KV。
type Setting struct {
	Key       string    `gorm:"primaryKey;size:64" json:"key"`
	Value     string    `gorm:"type:text" json:"value"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// AuditLog 管理员敏感操作审计。
type AuditLog struct {
	ID        uint64    `gorm:"primaryKey" json:"id"`
	ActorID   uint64    `gorm:"index" json:"actorId"`
	ActorName string    `gorm:"size:64" json:"actorName"`
	Action    string    `gorm:"size:64" json:"action"`
	Target    string    `gorm:"size:128" json:"target"`
	Detail    string    `gorm:"type:text" json:"detail"`
	IP        string    `gorm:"size:64" json:"ip"`
	CreatedAt time.Time `gorm:"index" json:"createdAt"`
}
