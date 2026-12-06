package controller

import (
	"encoding/json"
	"fmt"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"

	"yuki-platform/internal/common/apperr"
	"yuki-platform/internal/model"
)

// Events 是控制台 SSE 事件流：管理员接收渠道自动禁用/恢复事件。
// 普通用户没有需要推送的事件，直接 204，避免空连接常驻占用 goroutine。
func (h *Handler) Events(c *gin.Context) {
	user := currentUser(c)
	if user.Role < model.RoleAdmin {
		c.Status(http.StatusNoContent)
		return
	}
	// 单用户与全站都有连接上限，超出直接拒绝，客户端按退避重连。
	events, cancel, ok := h.S.Events.SubscribeFor(user.ID)
	if !ok {
		apperr.Abort(c, apperr.RateLimited("事件连接数过多，请关闭多余的控制台页面后重试"))
		return
	}
	defer cancel()

	c.Header("Content-Type", "text/event-stream; charset=utf-8")
	c.Header("Cache-Control", "no-cache")
	c.Header("Connection", "keep-alive")
	c.Header("X-Accel-Buffering", "no")
	c.Status(http.StatusOK)

	flusher, ok := c.Writer.(http.Flusher)
	if !ok {
		return
	}
	_, _ = fmt.Fprint(c.Writer, ": connected\n\n")
	flusher.Flush()

	ticker := time.NewTicker(20 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-c.Request.Context().Done():
			return
		case event, open := <-events:
			if !open {
				return
			}
			payload, err := json.Marshal(event)
			if err != nil {
				continue
			}
			_, _ = fmt.Fprintf(c.Writer, "event: message\ndata: %s\n\n", payload)
			flusher.Flush()
		case <-ticker.C:
			_, _ = fmt.Fprint(c.Writer, ": ping\n\n")
			flusher.Flush()
		}
	}
}
