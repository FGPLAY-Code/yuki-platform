package controller

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"yuki-platform/internal/service"
)

type refreshRequest struct {
	RefreshToken string `json:"refreshToken"`
}

func (h *Handler) Register(c *gin.Context) {
	var in service.RegisterInput
	if !bindJSON(c, &in) {
		return
	}
	result, err := h.S.Register(c.Request.Context(), in, c.ClientIP())
	if err != nil {
		fail(c, err)
		return
	}
	h.setRefreshCookie(c, result.RefreshToken)
	c.JSON(http.StatusOK, gin.H{
		"accessToken": result.AccessToken,
		"expiresIn":   int(service.AccessTokenTTL.Seconds()),
		"user":        result.User,
	})
}

func (h *Handler) Login(c *gin.Context) {
	var in struct {
		Account  string `json:"account"`
		Username string `json:"username"`
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if !bindJSON(c, &in) {
		return
	}
	account := in.Account
	if account == "" {
		account = in.Username
	}
	if account == "" {
		account = in.Email
	}
	result, err := h.S.Login(c.Request.Context(), account, in.Password, c.ClientIP())
	if err != nil {
		fail(c, err)
		return
	}
	h.setRefreshCookie(c, result.RefreshToken)
	c.JSON(http.StatusOK, gin.H{
		"accessToken": result.AccessToken,
		"expiresIn":   int(service.AccessTokenTTL.Seconds()),
		"user":        result.User,
	})
}

func (h *Handler) Refresh(c *gin.Context) {
	token, _ := c.Cookie(service.RefreshCookie)
	if token == "" {
		var body refreshRequest
		_ = c.ShouldBindJSON(&body)
		token = body.RefreshToken
	}
	result, err := h.S.Refresh(c.Request.Context(), token)
	if err != nil {
		h.clearRefreshCookie(c)
		fail(c, err)
		return
	}
	h.setRefreshCookie(c, result.RefreshToken)
	c.JSON(http.StatusOK, gin.H{
		"accessToken": result.AccessToken,
		"expiresIn":   int(service.AccessTokenTTL.Seconds()),
		"user":        result.User,
	})
}

func (h *Handler) Logout(c *gin.Context) {
	token, _ := c.Cookie(service.RefreshCookie)
	if token == "" {
		var body refreshRequest
		_ = c.ShouldBindJSON(&body)
		token = body.RefreshToken
	}
	h.S.Logout(c.Request.Context(), token)
	h.clearRefreshCookie(c)
	c.Status(http.StatusNoContent)
}

func (h *Handler) Self(c *gin.Context) {
	user, err := h.S.Self(c.Request.Context(), currentUser(c).ID)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, user)
}

// MyPlan 返回 Tide Plan 的每日免费额度状态。
func (h *Handler) MyPlan(c *gin.Context) {
	status, err := h.S.PlanStatus(c.Request.Context(), currentUser(c).ID)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, status)
}

func (h *Handler) UpdateSelf(c *gin.Context) {
	var in service.UpdateSelfInput
	if !bindJSON(c, &in) {
		return
	}
	user, err := h.S.UpdateSelf(c.Request.Context(), currentUser(c).ID, in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, user)
}

// PublicSettings 供登录页/注册页读取站点开关。
func (h *Handler) PublicSettings(c *gin.Context) {
	ctx := c.Request.Context()
	c.JSON(http.StatusOK, gin.H{
		"siteName":        h.S.Setting(ctx, "site_name", "Yuki Platform"),
		"announcement":    h.S.Setting(ctx, "announcement", ""),
		"registerEnabled": h.S.SettingBool(ctx, "register_enabled", h.S.Cfg.RegisterEnabled),
		"maintenanceMode": h.S.SettingBool(ctx, "maintenance_mode", false),
		"quotaPerUnit":    h.S.Cfg.QuotaPerUnit,
	})
}
