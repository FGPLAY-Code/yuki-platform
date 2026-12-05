-- 上游成本价与毛利统计（2026-12-05）
-- cost_* 为 NULL 表示成本未知；0 表示上游免费。成本字段只在管理端返回。

ALTER TABLE public.logs
    ADD COLUMN IF NOT EXISTS cost_quota bigint;

ALTER TABLE public.model_pricings
    ADD COLUMN IF NOT EXISTS cost_model_ratio numeric(10, 4);

ALTER TABLE public.model_pricings
    ADD COLUMN IF NOT EXISTS cost_completion_ratio numeric(10, 4);

-- 毛利看板按模型 + 时间聚合流水。
CREATE INDEX IF NOT EXISTS idx_logs_model_created
    ON public.logs (model_name, created_at DESC);