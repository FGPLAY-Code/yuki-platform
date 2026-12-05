package middleware

import (
	"context"
	"fmt"
	"log/slog"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/common/authctx"
	"yuki-platform/internal/service"
)

// userConcurrencyLimiter 是进程内并发计数器。
// 单节点部署下足够准确；多节点部署时需换成 Redis 信号量。
type userConcurrencyLimiter struct {
	mu        sync.Mutex
	counts    map[uint64]int
	limit     int
	refreshed time.Time
}

// currentLimit 每 5 秒回源一次 settings，避免每个请求都查库。
func (l *userConcurrencyLimiter) currentLimit(ctx context.Context, s *service.Service) int {
	l.mu.Lock()
	if !l.refreshed.IsZero() && time.Since(l.refreshed) < 5*time.Second {
		limit := l.limit
		l.mu.Unlock()
		return limit
	}
	l.mu.Unlock()

	limit := int(s.SettingInt64(ctx, "concurrency_user", int64(s.Cfg.MaxConcurrencyUser)))

	l.mu.Lock()
	l.limit = limit
	l.refreshed = time.Now()
	l.mu.Unlock()
	return limit
}

func (l *userConcurrencyLimiter) acquire(userID uint64, limit int) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.counts[userID] >= limit {
		return false
	}
	l.counts[userID]++
	return true
}

func (l *userConcurrencyLimiter) release(userID uint64) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.counts[userID] <= 1 {
		delete(l.counts, userID)
		return
	}
	l.counts[userID]--
}

// UserConcurrency 限制同一用户同时进行的请求数（默认 1）。
// 流式请求会一直占用名额，直到上游流结束或客户端断开。
// concurrency_user 设为 0 表示不限制并发。
func UserConcurrency(s *service.Service, log *slog.Logger) gin.HandlerFunc {
	limiter := &userConcurrencyLimiter{counts: make(map[uint64]int)}
	return func(c *gin.Context) {
		user, ok := authctx.GetUser(c)
		if !ok {
			c.Next()
			return
		}
		limit := limiter.currentLimit(c.Request.Context(), s)
		if limit <= 0 {
			c.Next()
			return
		}
		if !limiter.acquire(user.ID, limit) {
			log.Info("user concurrency limited", "user", user.ID, "limit", limit, "path", c.Request.URL.Path)
			c.Header("Retry-After", "1")
			apperr.Abort(c, apperr.RateLimited(fmt.Sprintf(
				"并发请求超限（当前上限 %d），请等待上一个请求结束后再试", limit)))
			return
		}
		defer limiter.release(user.ID)
		c.Next()
	}
}
