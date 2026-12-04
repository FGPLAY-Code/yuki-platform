import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { Boxes, Gauge, ShieldCheck } from 'lucide-react'
import { Logo } from '@/components/shared/logo'

const features = [
  {
    icon: ShieldCheck,
    title: '密钥只属于你',
    description: '上游渠道密钥 AES-256-GCM 加密，用户密钥仅存 SHA-256 摘要。',
  },
  {
    icon: Gauge,
    title: '额度精确到每次请求',
    description: '预扣 → 结算 → 退款，按 token 实时计费，余额响应头即时回写。',
  },
  {
    icon: Boxes,
    title: '一个端点，全部模型',
    description: 'OpenAI、Azure、Claude、Gemini 与自定义上游统一协议接入。',
  },
]

export function AuthLayout({
  children,
  headline,
  highlight,
  description,
}: {
  children: ReactNode
  headline: string
  highlight: string
  description: string
}) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden border-r border-border/60 bg-gradient-to-br from-bg-layer via-bg-base to-bg-layer/70 p-12 lg:flex">
        <div className="grid-lines absolute inset-0 opacity-60" />
        <div className="absolute -left-40 top-1/4 size-[560px] rounded-full bg-primary/[0.11] blur-[130px]" />
        <div className="absolute -bottom-32 right-0 size-[420px] rounded-full bg-info/[0.07] blur-[120px]" />

        <div className="relative z-10">
          <Logo />
        </div>

        <div className="relative z-10 max-w-[460px]">
          <div className="mb-5 inline-flex items-center gap-2 rounded-tag border border-primary/20 bg-primary-subtle px-2 py-1 text-[11px] font-medium text-primary">
            <span className="size-1 rounded-full bg-primary" />
            LLM API Gateway · v0.1
          </div>
          <h1 className="text-[40px] font-semibold leading-[1.15] tracking-[-0.03em] text-fg">
            {headline}
            <br />
            <span className="text-gradient-brand">{highlight}</span>
          </h1>
          <p className="mt-5 text-[13.5px] leading-relaxed text-fg-secondary">
            {description}
          </p>

          <ul className="mt-9 space-y-4">
            {features.map((feature) => (
              <li key={feature.title} className="flex gap-3">
                <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-[6px] border border-white/[0.06] bg-white/[0.03] text-primary">
                  <feature.icon className="size-3.5" strokeWidth={1.8} />
                </span>
                <div>
                  <div className="text-[12.5px] font-medium text-fg">
                    {feature.title}
                  </div>
                  <div className="mt-0.5 text-[12px] leading-relaxed text-fg-tertiary">
                    {feature.description}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10 flex items-center gap-6 text-[11.5px] text-fg-tertiary">
          <span className="font-mono">40+ 模型</span>
          <span className="h-3 w-px bg-border" />
          <span className="font-mono">99.9% 可用性</span>
          <span className="h-3 w-px bg-border" />
          <span className="font-mono">P95 &lt; 900ms</span>
        </div>
      </aside>

      <main className="flex flex-col items-center justify-center px-5 py-10 sm:px-8">
        <div className="mb-8 lg:hidden">
          <Logo />
        </div>
        <div className="w-full max-w-[360px]">{children}</div>
        <p className="mt-10 text-[11px] text-fg-tertiary">
          继续即表示同意{' '}
          <Link to="/register" className="text-fg-secondary underline-offset-2 hover:underline">
            服务条款
          </Link>{' '}
          与{' '}
          <span className="text-fg-secondary">隐私政策</span>
        </p>
      </main>
    </div>
  )
}