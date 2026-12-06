package controller

import (
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/common/httpx"
	"yuki-platform/internal/model"
	"yuki-platform/internal/service"
)

type channelView struct {
	model.Channel
	KeyConfigured bool    `json:"keyConfigured"`
	TodayRequests int64   `json:"todayRequests"`
	ErrorRate     float64 `json:"errorRate"`
	LatencyMs     *int    `json:"latencyMs"`
}

func viewChannel(ch model.Channel, stats map[uint64]service.ChannelStat) channelView {
	view := channelView{Channel: ch, KeyConfigured: len(ch.APIKeyEnc) > 0}
	if stat, ok := stats[ch.ID]; ok {
		view.TodayRequests = stat.Requests
		if stat.Requests > 0 {
			view.ErrorRate = float64(stat.Errors) / float64(stat.Requests) * 100
			if stat.AvgLatency > 0 {
				latency := int(stat.AvgLatency)
				view.LatencyMs = &latency
			}
		}
	}
	return view
}

// ── 用户 ─────────────────────────────────────────────────

func (h *Handler) AdminListUsers(c *gin.Context) {
	page, pageSize := httpx.Pagination(c)
	filter := service.UserFilter{
		Query:    c.Query("q"),
		Group:    c.Query("group"),
		Status:   queryInt(c, "status"),
		Page:     page,
		PageSize: pageSize,
	}
	rows, total, err := h.S.ListUsers(c.Request.Context(), filter)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"items": rows, "total": total, "page": page, "pageSize": pageSize,
	})
}

func (h *Handler) AdminGetUser(c *gin.Context) {
	id, ok := httpx.ParseUint(c, "id")
	if !ok {
		fail(c, apperr.Invalid("非法的用户 ID"))
		return
	}
	user, err := h.S.GetUser(c.Request.Context(), id)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, user)
}

func (h *Handler) AdminUpdateUser(c *gin.Context) {
	id, ok := httpx.ParseUint(c, "id")
	if !ok {
		fail(c, apperr.Invalid("非法的用户 ID"))
		return
	}
	var in service.UpdateUserInput
	if !bindJSON(c, &in) {
		return
	}
	user, err := h.S.UpdateUser(c.Request.Context(), currentActor(c), id, in, c.ClientIP())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, user)
}

func (h *Handler) AdminDeleteUser(c *gin.Context) {
	id, ok := httpx.ParseUint(c, "id")
	if !ok {
		fail(c, apperr.Invalid("非法的用户 ID"))
		return
	}
	if err := h.S.DeleteUser(c.Request.Context(), currentActor(c), id, c.ClientIP()); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// ── 渠道 ─────────────────────────────────────────────────

func (h *Handler) AdminChannelSuggestions(c *gin.Context) {
	items, err := h.S.ChannelSuggestions(c.Request.Context())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (h *Handler) AdminApplyChannelSuggestions(c *gin.Context) {
	applied, err := h.S.ApplyChannelSuggestions(c.Request.Context(), currentActor(c), c.ClientIP())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"applied": applied})
}

func (h *Handler) AdminListChannels(c *gin.Context) {
	rows, err := h.S.ListChannels(c.Request.Context())
	if err != nil {
		fail(c, err)
		return
	}
	stats, err := h.S.ChannelStatsSince(c.Request.Context(), time.Now().UTC().Truncate(24*time.Hour))
	if err != nil {
		fail(c, err)
		return
	}
	items := make([]channelView, 0, len(rows))
	for _, ch := range rows {
		items = append(items, viewChannel(ch, stats))
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (h *Handler) AdminCreateChannel(c *gin.Context) {
	var in service.ChannelInput
	if !bindJSON(c, &in) {
		return
	}
	ch, err := h.S.CreateChannel(c.Request.Context(), currentActor(c), in, c.ClientIP())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, viewChannel(*ch, nil))
}

func (h *Handler) AdminUpdateChannel(c *gin.Context) {
	id, ok := httpx.ParseUint(c, "id")
	if !ok {
		fail(c, apperr.Invalid("非法的渠道 ID"))
		return
	}
	var in service.ChannelInput
	if !bindJSON(c, &in) {
		return
	}
	ch, err := h.S.UpdateChannel(c.Request.Context(), currentActor(c), id, in, c.ClientIP())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, viewChannel(*ch, nil))
}

func (h *Handler) AdminDeleteChannel(c *gin.Context) {
	id, ok := httpx.ParseUint(c, "id")
	if !ok {
		fail(c, apperr.Invalid("非法的渠道 ID"))
		return
	}
	if err := h.S.DeleteChannel(c.Request.Context(), currentActor(c), id, c.ClientIP()); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) AdminSetChannelStatus(c *gin.Context) {
	id, ok := httpx.ParseUint(c, "id")
	if !ok {
		fail(c, apperr.Invalid("非法的渠道 ID"))
		return
	}
	var in struct {
		Status int `json:"status"`
	}
	if !bindJSON(c, &in) {
		return
	}
	if err := h.S.SetChannelStatus(c.Request.Context(), currentActor(c), id, in.Status, c.ClientIP()); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) AdminTestChannel(c *gin.Context) {
	id, ok := httpx.ParseUint(c, "id")
	if !ok {
		fail(c, apperr.Invalid("非法的渠道 ID"))
		return
	}
	ch, err := h.S.GetChannel(c.Request.Context(), id)
	if err != nil {
		fail(c, err)
		return
	}
	result, err := h.S.TestChannel(c.Request.Context(), ch)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, result)
}

// ── 计价 ─────────────────────────────────────────────────

func (h *Handler) AdminListPricing(c *gin.Context) {
	rows, err := h.S.ListPricing(c.Request.Context())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": rows})
}

func (h *Handler) AdminCreatePricing(c *gin.Context) {
	var in struct {
		ModelName string `json:"modelName"`
		service.PriceInput
	}
	if !bindJSON(c, &in) {
		return
	}
	name := in.ModelName
	if name == "" {
		fail(c, apperr.Invalid("模型名不能为空"))
		return
	}
	row, err := h.S.UpdatePricing(c.Request.Context(), currentActor(c), name, in.PriceInput, c.ClientIP())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, row)
}

func (h *Handler) AdminDeletePricingByQuery(c *gin.Context) {
	name := c.Query("model")
	if name == "" {
		fail(c, apperr.Invalid("模型名不能为空"))
		return
	}
	if err := h.S.DeletePricing(c.Request.Context(), currentActor(c), name, c.ClientIP()); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) AdminUpdatePricing(c *gin.Context) {
	name := c.Param("model")
	if name == "" {
		fail(c, apperr.Invalid("模型名不能为空"))
		return
	}
	var in service.PriceInput
	if !bindJSON(c, &in) {
		return
	}
	row, err := h.S.UpdatePricing(c.Request.Context(), currentActor(c), name, in, c.ClientIP())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, row)
}

func (h *Handler) AdminDeletePricing(c *gin.Context) {
	name := c.Param("model")
	if name == "" {
		fail(c, apperr.Invalid("模型名不能为空"))
		return
	}
	if err := h.S.DeletePricing(c.Request.Context(), currentActor(c), name, c.ClientIP()); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// ── 兑换码 ───────────────────────────────────────────────

func (h *Handler) AdminGenerateRedemptions(c *gin.Context) {
	var in service.GenerateRedemptionInput
	if !bindJSON(c, &in) {
		return
	}
	batch, err := h.S.GenerateRedemptions(c.Request.Context(), currentActor(c), in, c.ClientIP())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, batch)
}

func (h *Handler) AdminListRedemptionBatches(c *gin.Context) {
	rows, err := h.S.ListRedemptionBatches(c.Request.Context())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": rows})
}

func (h *Handler) AdminVoidBatch(c *gin.Context) {
	batchNo := c.Param("batchNo")
	count, err := h.S.VoidBatch(c.Request.Context(), currentActor(c), batchNo, c.ClientIP())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"voided": count})
}

func (h *Handler) AdminVoidRedemption(c *gin.Context) {
	id, ok := httpx.ParseUint(c, "id")
	if !ok {
		fail(c, apperr.Invalid("非法的兑换码 ID"))
		return
	}
	if err := h.S.VoidRedemption(c.Request.Context(), currentActor(c), id, c.ClientIP()); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// ── 日志与统计 ───────────────────────────────────────────

func (h *Handler) AdminLogs(c *gin.Context) {
	page, pageSize := httpx.Pagination(c)
	filter := service.LogFilter{
		Type:      queryInt(c, "type"),
		UserID:    queryUint(c, "userId"),
		Model:     c.Query("model"),
		Status:    queryInt(c, "status"),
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

func (h *Handler) AdminAuditLogs(c *gin.Context) {
	page, pageSize := httpx.Pagination(c)
	rows, total, err := h.S.ListAuditLogs(c.Request.Context(), page, pageSize, c.Query("q"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"items": rows, "total": total, "page": page, "pageSize": pageSize,
	})
}

func (h *Handler) AdminStats(c *gin.Context) {
	stats, err := h.S.AdminStats(c.Request.Context())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, stats)
}

// AdminMargin 返回近 N 天的收入、上游成本与毛利（默认 30 天，服务层上限 90 天）。
func (h *Handler) AdminMargin(c *gin.Context) {
	days := 30
	if raw := c.Query("days"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			days = parsed
		}
	}
	summary, err := h.S.Margin(c.Request.Context(), days)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, summary)
}

// AdminProbeModel 立即对单个模型做一次连通性巡检（管理端手动触发）。
func (h *Handler) AdminProbeModel(c *gin.Context) {
	var in struct {
		ModelName string `json:"modelName"`
	}
	if !bindJSON(c, &in) {
		return
	}
	result, err := h.S.ProbeModel(c.Request.Context(), in.ModelName)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, result)
}

// ── 站点设置 ─────────────────────────────────────────────

func (h *Handler) AdminGetSettings(c *gin.Context) {
	settings, err := h.S.AllSettings(c.Request.Context())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, settings)
}

func (h *Handler) AdminUpdateSettings(c *gin.Context) {
	var updates map[string]string
	if !bindJSON(c, &updates) {
		return
	}
	if err := h.S.UpdateSettings(c.Request.Context(), currentActor(c), updates, c.ClientIP()); err != nil {
		fail(c, err)
		return
	}
	settings, err := h.S.AllSettings(c.Request.Context())
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, settings)
}
