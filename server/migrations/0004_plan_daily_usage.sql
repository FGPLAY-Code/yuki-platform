-- Tide Plan 每日免费额度（2026-12-07）
-- 每个用户每天在套餐模型上有固定 token 免费额度，超出部分按正常价格扣余额。

ALTER TABLE public.abilities
    ADD COLUMN IF NOT EXISTS priority integer NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS public.plan_daily_usages (
    id bigserial PRIMARY KEY,
    user_id bigint NOT NULL,
    day date NOT NULL,
    model_name varchar(64) NOT NULL,
    tokens_used bigint NOT NULL DEFAULT 0,
    tokens_limit bigint NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_plan_daily_user_day_model
    ON public.plan_daily_usages (user_id, day, model_name);