package controller

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"yuki-platform/internal/common/httpx"
	"yuki-platform/internal/model"
	"yuki-platform/internal/service"
)

func (h *Handler) UserLogs(c *gin.Context) {
	page, pageSize := httpx.Pagination(c)
	userID := currentUser(c).ID
	logType := model.LogTypeConsume
	if rawType := queryInt(c, "type"); rawType != nil &&
		(*rawType == model.LogTypeRecharge || *rawType == model.LogTypeConsume || *rawType == model.LogTypeAdmin) {
		logType = *rawType
	}
	status := queryInt(c, "status")
	filter := service.LogFilter{
		Type:      &logType,
		UserID:    &userID,
		Model:     c.Query("model"),
		Status:    status,
		RequestID: c.Query("requestId"),
		From:      queryTime(c, "from"),
		To:        queryTime(c, "to"),
		Page:      page,
		PageSize:  pageSize,
	}
	rows, total, err := h.S.ListLogs(c.Request.Context(), filter)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"items": rows, "total": total, "page": page, "pageSize": pageSize,
	})
}

func (h *Handler) MyModels(c *gin.Context) {
	rows, err := h.S.AvailableModels(c.Request.Context(), currentUser(c).Group)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": rows})
}

func (h *Handler) PublicPricing(c *gin.Context) {
	rows, err := h.S.PublicPricing(c.Request.Context())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": rows})
}

func (h *Handler) Dashboard(c *gin.Context) {
	data, err := h.S.Dashboard(c.Request.Context(), currentUser(c).ID)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, data)
}

func (h *Handler) Redeem(c *gin.Context) {
	var in struct {
		Code string `json:"code"`
	}
	if !bindJSON(c, &in) {
		return
	}
	result, err := h.S.Redeem(c.Request.Context(), currentUser(c).ID, in.Code, c.ClientIP())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, result)
}

func (h *Handler) MyRedemptions(c *gin.Context) {
	rows, err := h.S.MyRedemptions(c.Request.Context(), currentUser(c).ID)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": rows})
}
