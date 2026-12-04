package controller

import (
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/common/authctx"
	"yuki-platform/internal/model"
	"yuki-platform/internal/service"
)

// Handler 汇总控制台 HTTP 处理函数。
type Handler struct {
	S   *service.Service
	Log *slog.Logger
}

func New(s *service.Service, log *slog.Logger) *Handler {
	return &Handler{S: s, Log: log}
}

func currentUser(c *gin.Context) *authctx.User {
	return authctx.MustUser(c)
}

func currentActor(c *gin.Context) *model.User {
	u := currentUser(c)
	if u == nil {
		return nil
	}
	return &model.User{ID: u.ID, Username: u.Username, Role: u.Role, Group: u.Group}
}

func (h *Handler) setRefreshCookie(c *gin.Context, token string) {
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(service.RefreshCookie, token, int(service.RefreshTokenTTL.Seconds()),
		"/api/user", "", h.S.Cfg.IsProduction(), true)
}

func (h *Handler) clearRefreshCookie(c *gin.Context) {
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(service.RefreshCookie, "", -1, "/api/user", "", h.S.Cfg.IsProduction(), true)
}

func fail(c *gin.Context, err error) {
	apperr.Abort(c, err)
}

func bindJSON(c *gin.Context, dst any) bool {
	if err := c.ShouldBindJSON(dst); err != nil {
		fail(c, apperr.Invalid("请求体格式错误"))
		return false
	}
	return true
}

func queryInt(c *gin.Context, key string) *int {
	raw := c.Query(key)
	if raw == "" {
		return nil
	}
	v, err := strconv.Atoi(raw)
	if err != nil {
		return nil
	}
	return &v
}

func queryUint(c *gin.Context, key string) *uint64 {
	raw := c.Query(key)
	if raw == "" {
		return nil
	}
	v, err := strconv.ParseUint(raw, 10, 64)
	if err != nil {
		return nil
	}
	return &v
}

func queryTime(c *gin.Context, key string) *time.Time {
	raw := c.Query(key)
	if raw == "" {
		return nil
	}
	t, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		return nil
	}
	t = t.UTC()
	return &t
}
