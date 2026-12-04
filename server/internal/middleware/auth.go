package middleware

import (
	"strings"

	"github.com/gin-gonic/gin"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/common/authctx"
	"yuki-platform/internal/model"
	"yuki-platform/internal/service"
)

// JWTAuth 校验控制台 access token，并从数据库加载最新用户状态。
func JWTAuth(s *service.Service) gin.HandlerFunc {
	return func(c *gin.Context) {
		raw := bearerToken(c.GetHeader("Authorization"))
		if raw == "" {
			apperr.Abort(c, apperr.E(401, apperr.CodeUnauthorized, "请先登录"))
			return
		}
		claims, err := s.ParseAccess(raw)
		if err != nil {
			apperr.Abort(c, err)
			return
		}
		user, err := s.Self(c.Request.Context(), claims.UserID)
		if err != nil {
			apperr.Abort(c, apperr.E(401, apperr.CodeTokenExpired, "登录状态已失效，请重新登录"))
			return
		}
		if user.Status != model.UserStatusActive {
			apperr.Abort(c, apperr.Forbidden("账号已被禁用或封禁"))
			return
		}
		authctx.SetUser(c, &authctx.User{
			ID: user.ID, Username: user.Username, Role: user.Role,
			Group: user.Group, Status: user.Status, Quota: user.Quota,
		})
		c.Next()
	}
}

// AdminOnly 要求管理员及以上角色。
func AdminOnly() gin.HandlerFunc {
	return func(c *gin.Context) {
		user, ok := authctx.GetUser(c)
		if !ok {
			apperr.Abort(c, apperr.Unauthorized("请先登录"))
			return
		}
		if user.Role < model.RoleAdmin {
			apperr.Abort(c, apperr.Forbidden("需要管理员权限"))
			return
		}
		c.Next()
	}
}

// SuperAdminOnly 要求超级管理员。
func SuperAdminOnly() gin.HandlerFunc {
	return func(c *gin.Context) {
		user, ok := authctx.GetUser(c)
		if !ok {
			apperr.Abort(c, apperr.Unauthorized("请先登录"))
			return
		}
		if user.Role < model.RoleSuperAdmin {
			apperr.Abort(c, apperr.Forbidden("需要超级管理员权限"))
			return
		}
		c.Next()
	}
}

// TokenAuth 校验数据面 API Key。
func TokenAuth(s *service.Service) gin.HandlerFunc {
	return func(c *gin.Context) {
		raw := bearerToken(c.GetHeader("Authorization"))
		if raw == "" {
			raw = strings.TrimSpace(c.GetHeader("X-Api-Key"))
		}
		auth, err := s.AuthenticateAPIKey(c.Request.Context(), raw, c.ClientIP())
		if err != nil {
			apperr.Abort(c, err)
			return
		}
		authctx.SetUser(c, &authctx.User{
			ID: auth.UserID, Username: auth.Username, Role: auth.Role,
			Group: auth.Group, Status: auth.UserStatus,
		})
		authctx.SetToken(c, &authctx.Token{
			ID: auth.TokenID, UserID: auth.UserID, KeyPrefix: auth.KeyPrefix,
			Status: auth.TokenStatus, RemainQuota: auth.RemainQuota,
			UnlimitedQuota: auth.UnlimitedQuota,
			ModelLimits:    auth.ModelLimits, IPLimits: auth.IPLimits,
		})
		c.Next()
	}
}

// bearerToken 提取 Authorization: Bearer <token>。
func bearerToken(header string) string {
	header = strings.TrimSpace(header)
	if len(header) > 7 && strings.EqualFold(header[:7], "bearer ") {
		return strings.TrimSpace(header[7:])
	}
	return ""
}
