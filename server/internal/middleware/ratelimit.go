package middleware

import (
	"log/slog"
	"strconv"
	"strings"

	"github.com/gin-gonic/gin"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/common/authctx"
	"yuki-platform/internal/service"
)

// RateLimit 解析 "60/min" 形式的限流配置。
func RateLimit(raw string, fallbackPerMin float64) (ratePerSecond, burst float64) {
	parts := strings.Split(strings.TrimSpace(raw), "/")
	if len(parts) != 2 {
		return fallbackPerMin / 60, fallbackPerMin
	}
	n, err := strconv.ParseFloat(strings.TrimSpace(parts[0]), 64)
	if err != nil || n <= 0 {
		return fallbackPerMin / 60, fallbackPerMin
	}
	unit := strings.ToLower(strings.TrimSpace(parts[1]))
	switch {
	case strings.HasPrefix(unit, "s"):
		return n, n
	case strings.HasPrefix(unit, "h"):
		return n / 3600, n
	default: // min
		return n / 60, n
	}
}

// UserRateLimit 按用户维度做数据面限流；Redis 故障时放行（可用性优先）。
func UserRateLimit(s *service.Service, log *slog.Logger) gin.HandlerFunc {
	return func(c *gin.Context) {
		user, ok := authctx.GetUser(c)
		if !ok {
			c.Next()
			return
		}
		raw := s.Setting(c.Request.Context(), "rate_limit_user", s.Cfg.RateLimitUser)
		rate, burst := RateLimit(raw, 60)
		bucket := "user:" + strconv.FormatUint(user.ID, 10)
		allowed, err := s.Store.Allow(c.Request.Context(), bucket, rate, burst, 1)
		if err != nil {
			log.Warn("rate limit backend error; fail open", "err", err)
			c.Next()
			return
		}
		if !allowed {
			apperr.Abort(c, apperr.RateLimited("请求过于频繁，请稍后重试"))
			return
		}
		c.Next()
	}
}

// IPRateLimit 用于登录/注册/兑换等未认证入口。
func IPRateLimit(s *service.Service, log *slog.Logger) gin.HandlerFunc {
	return func(c *gin.Context) {
		raw := s.Setting(c.Request.Context(), "rate_limit_ip", s.Cfg.RateLimitIP)
		rate, burst := RateLimit(raw, 20)
		bucket := "ip:" + c.ClientIP()
		allowed, err := s.Store.Allow(c.Request.Context(), bucket, rate, burst, 1)
		if err != nil {
			log.Warn("ip rate limit backend error; fail open", "err", err)
			c.Next()
			return
		}
		if !allowed {
			apperr.Abort(c, apperr.RateLimited("请求过于频繁，请稍后重试"))
			return
		}
		c.Next()
	}
}
