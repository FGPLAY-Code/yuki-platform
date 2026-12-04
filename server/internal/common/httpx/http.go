package httpx

import (
	"strconv"

	"github.com/gin-gonic/gin"
)

// Pagination 统一分页参数：page 从 1 开始，pageSize 默认 20、上限 100。
func Pagination(c *gin.Context) (page, pageSize int) {
	page, _ = strconv.Atoi(c.DefaultQuery("page", "1"))
	pageSize, _ = strconv.Atoi(c.DefaultQuery("pageSize", "20"))
	if page < 1 {
		page = 1
	}
	if pageSize < 1 {
		pageSize = 20
	}
	if pageSize > 100 {
		pageSize = 100
	}
	return page, pageSize
}

// Offset 返回 SQL OFFSET。
func Offset(page, pageSize int) int {
	return (page - 1) * pageSize
}

// ParseUint 解析路径参数中的 uint64。
func ParseUint(c *gin.Context, name string) (uint64, bool) {
	raw := c.Param(name)
	id, err := strconv.ParseUint(raw, 10, 64)
	if err != nil || id == 0 {
		return 0, false
	}
	return id, true
}
