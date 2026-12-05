package service

import (
	"context"
	"time"

	"yuki-platform/internal/common/apperr"
)

// MarginModel 是单个模型的收入、上游成本与毛利。
type MarginModel struct {
	ModelName       string `json:"modelName"`
	Requests        int64  `json:"requests"`
	SuccessRequests int64  `json:"successRequests"`
	// Revenue / Cost / Margin 均为 quota 单位（1 USD = 500,000 quota）。
	Revenue          int64   `json:"revenue"`
	Cost             int64   `json:"cost"`
	Margin           int64   `json:"margin"`
	MarginRate       float64 `json:"marginRate"`
	UnpricedRequests int64   `json:"unpricedRequests"`
	UnpricedRevenue  int64   `json:"unpricedRevenue"`
	CostConfigured   bool    `json:"costConfigured"`
}

// MarginSummary 是近 N 天的平台成本与毛利汇总。
type MarginSummary struct {
	Days             int           `json:"days"`
	Requests         int64         `json:"requests"`
	SuccessRequests  int64         `json:"successRequests"`
	PricedRequests   int64         `json:"pricedRequests"`
	Revenue          int64         `json:"revenue"`
	Cost             int64         `json:"cost"`
	Margin           int64         `json:"margin"`
	MarginRate       float64       `json:"marginRate"`
	UnpricedRequests int64         `json:"unpricedRequests"`
	UnpricedRevenue  int64         `json:"unpricedRevenue"`
	Models           []MarginModel `json:"models"`
}

// Margin 汇总近 days 天的收入与上上游成本。
// 只有 cost_quota 非 NULL 的请求才纳入毛利计算，未配置成本价的请求单独统计，
// 避免把“成本未知”当成 0 而高估毛利。
func (s *Service) Margin(ctx context.Context, days int) (*MarginSummary, error) {
	if days <= 0 {
		days = 30
	}
	if days > 90 {
		days = 90
	}
	from := time.Now().UTC().AddDate(0, 0, -days)

	out := &MarginSummary{Days: days}
	// 汇总查询单独用一个不含切片字段的结构体，GORM 无法把行扫描进带 slice 的结构。
	var totals struct {
		Requests         int64
		SuccessRequests  int64
		PricedRequests   int64
		Revenue          int64
		Cost             int64
		UnpricedRequests int64
		UnpricedRevenue  int64
	}
	if err := s.DB.WithContext(ctx).Raw(`
		SELECT COUNT(*)::bigint AS requests,
		       COUNT(*) FILTER (WHERE status = 1)::bigint AS success_requests,
		       COUNT(*) FILTER (WHERE status = 1 AND cost_quota IS NOT NULL)::bigint AS priced_requests,
		       COALESCE(SUM(quota) FILTER (WHERE cost_quota IS NOT NULL), 0)::bigint AS revenue,
		       COALESCE(SUM(cost_quota), 0)::bigint AS cost,
		       COUNT(*) FILTER (WHERE status = 1 AND cost_quota IS NULL)::bigint AS unpriced_requests,
		       COALESCE(SUM(quota) FILTER (WHERE cost_quota IS NULL), 0)::bigint AS unpriced_revenue
		FROM logs
		WHERE type = 2 AND created_at >= ?`, from).Scan(&totals).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	out.Requests = totals.Requests
	out.SuccessRequests = totals.SuccessRequests
	out.PricedRequests = totals.PricedRequests
	out.Revenue = totals.Revenue
	out.Cost = totals.Cost
	out.UnpricedRequests = totals.UnpricedRequests
	out.UnpricedRevenue = totals.UnpricedRevenue
	out.Margin = out.Revenue - out.Cost
	out.MarginRate = marginPercent(out.Revenue, out.Cost)

	// 以计价表为基准 LEFT JOIN 流水，未产生调用的模型也会出现在看板上。
	// 注意 COUNT(l.id) 而不是 COUNT(*)：LEFT JOIN 无流水时会产生一行 NULL。
	var rows []MarginModel
	if err := s.DB.WithContext(ctx).Raw(`
		SELECT p.model_name,
		       COUNT(l.id)::bigint AS requests,
		       COUNT(l.id) FILTER (WHERE l.status = 1)::bigint AS success_requests,
		       COALESCE(SUM(l.quota) FILTER (WHERE l.cost_quota IS NOT NULL), 0)::bigint AS revenue,
		       COALESCE(SUM(l.cost_quota), 0)::bigint AS cost,
		       COUNT(l.id) FILTER (WHERE l.status = 1 AND l.cost_quota IS NULL)::bigint AS unpriced_requests,
		       COALESCE(SUM(l.quota) FILTER (WHERE l.cost_quota IS NULL), 0)::bigint AS unpriced_revenue,
		       (p.cost_model_ratio IS NOT NULL) AS cost_configured
		FROM model_pricings p
		LEFT JOIN logs l
		       ON l.model_name = p.model_name AND l.type = 2 AND l.created_at >= ?
		GROUP BY p.model_name, p.cost_model_ratio
		ORDER BY revenue DESC, p.model_name ASC`, from).Scan(&rows).Error; err != nil {
		return nil, apperr.Internal(err)
	}
	if rows == nil {
		rows = []MarginModel{}
	}
	for i := range rows {
		rows[i].Margin = rows[i].Revenue - rows[i].Cost
		rows[i].MarginRate = marginPercent(rows[i].Revenue, rows[i].Cost)
	}
	out.Models = rows
	return out, nil
}

func marginPercent(revenue, cost int64) float64 {
	if revenue == 0 {
		return 0
	}
	return float64(revenue-cost) / float64(revenue) * 100
}
