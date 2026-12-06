-- 模型服务状态（2026-12-06）
-- 1=已上架  2=暂停服务（广场显示维护中）  3=已下架（不服务、不展示、不探测）
-- 状态仅用于后台与调度，公开接口只输出 active/maintenance。
--
-- 只在首次加列时回填；重跑不会覆盖管理员手工设置过的状态。

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'model_pricings'
          AND column_name = 'status'
    ) THEN
        ALTER TABLE public.model_pricings
            ADD COLUMN status smallint NOT NULL DEFAULT 1;

        -- 没有任何启用渠道的模型归为已下架；有可用渠道的归为已上架。
        UPDATE public.model_pricings mp
        SET status = CASE
            WHEN EXISTS (
                SELECT 1
                FROM public.abilities a
                JOIN public.channels c ON c.id = a.channel_id
                WHERE a.model = mp.model_name
                  AND a.enabled = true
                  AND c.status = 1
            ) THEN 1
            ELSE 3
        END;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_model_pricings_status
    ON public.model_pricings (status);