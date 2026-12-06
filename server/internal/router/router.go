package router

import (
	"log/slog"
	"net/http"

	"github.com/gin-gonic/gin"

	"yuki-platform/internal/config"
	"yuki-platform/internal/controller"
	"yuki-platform/internal/middleware"
	"yuki-platform/internal/relay"
	"yuki-platform/internal/service"
)

// New 组装路由与中间件。
func New(s *service.Service, cfg *config.Config, log *slog.Logger) *gin.Engine {
	if cfg.IsProduction() {
		gin.SetMode(gin.ReleaseMode)
	}

	r := gin.New()
	// 只信任部署时声明的反代地址；默认仅本机（Caddy）。
	// 未列入的地址直连后端时，伪造的 X-Forwarded-For 会被忽略。
	if err := r.SetTrustedProxies(cfg.TrustedProxies); err != nil {
		log.Warn("invalid trusted proxies; falling back to loopback only", "err", err)
		_ = r.SetTrustedProxies([]string{"127.0.0.1", "::1"})
	}
	r.Use(
		middleware.RequestID(),
		middleware.Recovery(log),
		middleware.CORS(cfg.CORSOrigins),
		middleware.AccessLog(log),
	)

	r.GET("/healthz", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "service": "yuki-platform"})
	})
	r.GET("/readyz", func(c *gin.Context) {
		sqlDB, err := s.DB.DB()
		if err != nil || sqlDB.PingContext(c.Request.Context()) != nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{"status": "db_unavailable"})
			return
		}
		if err := s.Store.Client().Ping(c.Request.Context()).Err(); err != nil {
			c.JSON(http.StatusServiceUnavailable, gin.H{"status": "redis_unavailable"})
			return
		}
		c.JSON(http.StatusOK, gin.H{"status": "ready"})
	})

	h := controller.New(s, log)
	relayHandler := relay.New(s, log)

	api := r.Group("/api", middleware.BodyLimit(2<<20))
	api.GET("/settings/public", h.PublicSettings)
	api.GET("/pricing", h.PublicPricing)
	api.POST("/user/register", middleware.IPRateLimit(s, log), h.Register)
	api.POST("/user/login", middleware.IPRateLimit(s, log), h.Login)
	api.POST("/user/refresh", middleware.IPRateLimit(s, log), h.Refresh)
	api.POST("/user/logout", h.Logout)

	user := api.Group("/user", middleware.JWTAuth(s))
	{
		user.GET("/self", h.Self)
		user.PUT("/self", h.UpdateSelf)
		user.GET("/plan", h.MyPlan)
		user.POST("/token", h.CreateToken)
		user.GET("/token", h.ListTokens)
		user.PUT("/token/:id", h.UpdateToken)
		user.DELETE("/token/:id", h.DeleteToken)
		user.POST("/redemption", middleware.IPRateLimit(s, log), h.Redeem)
		user.GET("/redemption", h.MyRedemptions)
		user.GET("/log", h.UserLogs)
		user.GET("/models", h.MyModels)
		user.GET("/dashboard", h.Dashboard)
		user.GET("/events", h.Events)
	}

	admin := api.Group("/admin", middleware.JWTAuth(s), middleware.AdminOnly())
	{
		admin.GET("/user", h.AdminListUsers)
		admin.GET("/user/:id", h.AdminGetUser)
		admin.PUT("/user/:id", h.AdminUpdateUser)
		admin.DELETE("/user/:id", h.AdminDeleteUser)

		admin.GET("/channel", h.AdminListChannels)
		admin.GET("/channel/suggestions", h.AdminChannelSuggestions)
		admin.POST("/channel/suggestions/apply", h.AdminApplyChannelSuggestions)
		admin.POST("/channel", h.AdminCreateChannel)
		admin.PUT("/channel/:id", h.AdminUpdateChannel)
		admin.DELETE("/channel/:id", h.AdminDeleteChannel)
		admin.PUT("/channel/:id/status", h.AdminSetChannelStatus)
		admin.POST("/channel/:id/test", h.AdminTestChannel)

		admin.GET("/pricing", h.AdminListPricing)
		admin.POST("/pricing", h.AdminCreatePricing)
		admin.DELETE("/pricing", h.AdminDeletePricingByQuery)
		admin.PUT("/pricing/:model", h.AdminUpdatePricing)
		admin.DELETE("/pricing/:model", h.AdminDeletePricing)

		admin.POST("/redemption", h.AdminGenerateRedemptions)
		admin.GET("/redemption/batches", h.AdminListRedemptionBatches)
		admin.PUT("/redemption/:id/void", h.AdminVoidRedemption)
		admin.POST("/redemption/batch/:batchNo/void", h.AdminVoidBatch)

		admin.GET("/log", h.AdminLogs)
		admin.GET("/audit", h.AdminAuditLogs)
		admin.GET("/stats", h.AdminStats)
		admin.GET("/stats/margin", h.AdminMargin)
		admin.POST("/model/probe", h.AdminProbeModel)
		admin.GET("/settings", h.AdminGetSettings)
		admin.PUT("/settings", middleware.SuperAdminOnly(), h.AdminUpdateSettings)
	}

	// 单用户并发限制：chat / embeddings / anthropic 共用一个计数器，
	// 流式请求在结束前一直占用名额。GET /models 属于元数据，不占并发名额。
	concurrency := middleware.UserConcurrency(s, log)

	v1 := r.Group("/v1",
		middleware.TokenAuth(s),
		middleware.Maintenance(s),
	)
	{
		v1.POST("/chat/completions", concurrency, relayHandler.ChatCompletions)
		v1.POST("/embeddings", concurrency, relayHandler.Embeddings)
		v1.GET("/models", relayHandler.Models)
	}

	// Tide Plan 端点：只提供套餐模型，按每日免费额度计费，与 /v1 的按量计费分开。
	tide := r.Group("/tide/v1",
		middleware.TokenAuth(s),
		middleware.Maintenance(s),
		middleware.PlanScope(),
	)
	{
		tide.POST("/chat/completions", concurrency, relayHandler.ChatCompletions)
		tide.GET("/models", relayHandler.TideModels)
	}

	// Claude 原生协议入口：Anthropic SDK 用 x-api-key + anthropic-version。
	anthropic := r.Group("/anthropic/v1",
		middleware.TokenAuth(s),
		middleware.Maintenance(s),
	)
	{
		anthropic.POST("/messages", concurrency, relayHandler.AnthropicMessages)
	}

	r.NoRoute(func(c *gin.Context) {
		c.JSON(http.StatusNotFound, gin.H{
			"error": gin.H{"message": "接口不存在", "type": "yuki_error", "code": "NOT_FOUND"},
		})
	})

	return r
}
