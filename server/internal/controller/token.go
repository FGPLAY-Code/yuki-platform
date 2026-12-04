package controller

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/common/httpx"
	"yuki-platform/internal/service"
)

func (h *Handler) CreateToken(c *gin.Context) {
	var in service.CreateTokenInput
	if !bindJSON(c, &in) {
		return
	}
	fullKey, token, err := h.S.CreateToken(c.Request.Context(), currentUser(c).ID, in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{
		"key":   fullKey,
		"token": token,
	})
}

func (h *Handler) ListTokens(c *gin.Context) {
	rows, err := h.S.ListTokens(c.Request.Context(), currentUser(c).ID)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": rows})
}

func (h *Handler) UpdateToken(c *gin.Context) {
	id, ok := httpx.ParseUint(c, "id")
	if !ok {
		fail(c, apperr.Invalid("非法的密钥 ID"))
		return
	}
	var in service.UpdateTokenInput
	if !bindJSON(c, &in) {
		return
	}
	token, err := h.S.UpdateToken(c.Request.Context(), currentUser(c).ID, id, in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, token)
}

func (h *Handler) DeleteToken(c *gin.Context) {
	id, ok := httpx.ParseUint(c, "id")
	if !ok {
		fail(c, apperr.Invalid("非法的密钥 ID"))
		return
	}
	if err := h.S.DeleteToken(c.Request.Context(), currentUser(c).ID, id); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}
