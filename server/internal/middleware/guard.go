package middleware

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/common/authctx"
	"yuki-platform/internal/model"
	"yuki-platform/internal/service"
)

// BodyLimit 限制请求体大小（字节）。
func BodyLimit(max int64) gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.Body != nil {
			c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, max)
		}
		c.Next()
	}
}

// PlanScopeKey 标记请求是否来自 Tide Plan 端点（/tide/v1）。
const PlanScopeKey = "yuki_plan_scope"

// PlanScope 标记 Tide Plan 端点：该端点只提供套餐模型，并使用每日免费额度。
func PlanScope() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Set(PlanScopeKey, true)
		c.Next()
	}
}

// Maintenance 在站点维护模式下拒绝普通用户的数据面请求。
func Maintenance(s *service.Service) gin.HandlerFunc {
	return func(c *gin.Context) {
		if !s.SettingBool(c.Request.Context(), "maintenance_mode", false) {
			c.Next()
			return
		}
		if user, ok := authctx.GetUser(c); ok && user.Role >= model.RoleAdmin {
			c.Next()
			return
		}
		apperr.Abort(c, apperr.E(http.StatusServiceUnavailable, "MAINTENANCE", "站点维护中，请稍后再试"))
	}
}
