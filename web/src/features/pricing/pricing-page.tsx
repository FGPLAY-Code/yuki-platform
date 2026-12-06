import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, Boxes, Search, Sparkles } from 'lucide-react'
import type { ModelCategory, PricingModel } from '@/types/api'
import { endpoints } from '@/lib/api'
import { errorMessage } from '@/lib/api-client'
import { toPricingModel } from '@/lib/adapters'
import { providerLabel } from '@/lib/model-meta'
import { formatUSD } from '@/lib/format'
import { PageHeader } from '@/components/shared/page-header'
import { EmptyState } from '@/components/shared/empty-state'
import { StatusDot } from '@/components/shared/status-dot'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { cn, trackReveal } from '@/lib/utils'

const categories: { key: 'all' | ModelCategory; labelKey: string }[] = [
  { key: 'all', labelKey: 'pricing.categories.all' },
  { key: 'chat', labelKey: 'pricing.categories.chat' },
  { key: 'vision', labelKey: 'pricing.categories.vision' },
  { key: 'embedding', labelKey: 'pricing.categories.embedding' },
]

export function PricingPage() {
  const { t, i18n } = useTranslation('user')
  const navigate = useNavigate()
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<'all' | ModelCategory>('all')

  const pricingQuery = useQuery({
    queryKey: ['pricing', 'public'],
    queryFn: endpoints.publicPricing,
    staleTime: 120_000,
  })
  const modelsQuery = useQuery({
    queryKey: ['models', 'mine'],
    queryFn: endpoints.myModels,
    staleTime: 60_000,
  })

  const models = useMemo(() => {
    const availability = new Map(
      (modelsQuery.data?.items ?? []).map((item) => [item.name, item]),
    )
    return (pricingQuery.data?.items ?? []).map((item) =>
      toPricingModel(
        item,
        availability.get(item.modelName) ?? {
          name: item.modelName,
          channels: 0,
        },
      ),
    )
  }, [pricingQuery.data, modelsQuery.data])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return models.filter((model) => {
      if (category !== 'all' && model.category !== category) return false
      if (!q) return true
      const developer = providerLabel(model.provider).toLowerCase()
      return (
        model.name.toLowerCase().includes(q) ||
        model.provider.toLowerCase().includes(q) ||
        developer.includes(q) ||
        model.description.includes(q)
      )
    })
  }, [models, search, category, i18n.language])

  if (pricingQuery.isLoading) {
    return (
      <>
        <PageHeader
          title={t('pricing.title')}
          description={t('pricing.loading')}
        />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((index) => (
            <Card key={index} className="h-[260px] animate-pulse bg-bg-card/60" />
          ))}
        </div>
      </>
    )
  }
  if (pricingQuery.isError) {
    return (
      <>
        <PageHeader title={t('pricing.title')} description={t('pricing.error')} />
        <Card className="flex flex-col items-center gap-3 px-6 py-16 text-center">
          <p className="text-[13px] text-fg-secondary">
            {errorMessage(pricingQuery.error)}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void pricingQuery.refetch()}
          >
            {t('actions.retry')}
          </Button>
        </Card>
      </>
    )
  }

  return (
    <>
      <PageHeader
        title={t('pricing.title')}
        description={t('pricing.description')}
        actions={
          <Badge variant="info" size="md">
            {t('pricing.badge')}
          </Badge>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-tertiary" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('pricing.searchPlaceholder')}
            className="w-[260px] pl-9"
          />
        </div>
        <div className="flex items-center gap-0.5 rounded-control border border-border bg-bg-input p-0.5">
          {categories.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setCategory(item.key)}
              className={cn(
                'h-7 rounded-[4px] px-3 text-[12.5px] transition-colors',
                category === item.key
                  ? 'bg-bg-elevated text-fg shadow-[0_1px_2px_rgba(0,0,0,0.25)]'
                  : 'text-fg-tertiary hover:text-fg-secondary',
              )}
            >
              {t(item.labelKey)}
            </button>
          ))}
        </div>
        <span className="ml-auto text-[12px] text-fg-tertiary">
          {t('pricing.modelCount', { count: filtered.length })}
        </span>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={Boxes}
            title={t('pricing.empty.title')}
            description={t('pricing.empty.description')}
            action={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearch('')
                  setCategory('all')
                }}
              >
                {t('pricing.empty.clear')}
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((model) => (
            <ModelCard
              key={model.id}
              model={model}
              onUse={() => navigate('/keys?new=1')}
            />
          ))}
        </div>
      )}

      <Card className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-4">
        <div className="flex items-center gap-2 text-[12.5px] text-fg-secondary">
          <Sparkles className="size-3.5 text-primary" />
          {t('pricing.rules.title')}
        </div>
        <p className="text-[12px] text-fg-tertiary">
          {t('pricing.rules.description')}
        </p>
        <div className="ml-auto flex items-center gap-4 font-mono text-[11px] text-fg-tertiary">
          <span>1 USD = 500,000 quota</span>
          <span className="h-3 w-px bg-border" />
          <span>{t('pricing.rules.utcCutoff')}</span>
        </div>
      </Card>
    </>
  )
}

function ModelCard({
  model,
  onUse,
}: {
  model: PricingModel
  onUse: () => void
}) {
  const { t } = useTranslation('user')
  const maintenance = model.serviceStatus === 'maintenance'

  return (
    <Card
      onPointerMove={trackReveal}
      className={cn(
        'reveal group flex flex-col overflow-hidden p-0 transition-[border-color,transform] duration-200',
        'hover:-translate-y-0.5 hover:border-primary/30',
      )}
    >
      <div className="p-5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-fg-tertiary">
            <span className="size-1.5 rounded-full bg-primary/60" />
            {providerLabel(model.provider)}
          </span>
          <span className="flex items-center gap-1.5 text-[11px] text-fg-tertiary">
            <StatusDot tone={maintenance ? 'warning' : 'success'} />
            {maintenance
              ? t('pricing.status.maintenance')
              : t('pricing.status.active')}
          </span>
        </div>

        <h3 className="mt-3 text-[16px] font-semibold text-fg">{model.name}</h3>
        <p className="mt-1.5 line-clamp-2 min-h-[36px] text-[12px] leading-relaxed text-fg-secondary">
          {t(`pricing.descriptions.${model.id}`, {
            defaultValue: model.description,
          })}
        </p>

        <div className="mt-4 grid grid-cols-2 divide-x divide-border/60 rounded-control border border-border/70 bg-bg-input/50">
          <div className="px-3 py-2.5">
            <div className="text-[10.5px] text-fg-tertiary">
              {t('pricing.inputPrice')}
            </div>
            <div className="mt-0.5 font-mono text-[15px] tabular text-fg">
              {formatUSD(model.inputPrice)}
            </div>
          </div>
          <div className="px-3 py-2.5">
            <div className="text-[10.5px] text-fg-tertiary">
              {t('pricing.outputPrice')}
            </div>
            <div className="mt-0.5 font-mono text-[15px] tabular text-fg">
              {model.outputPrice > 0 ? formatUSD(model.outputPrice) : '—'}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-auto flex items-center gap-3 border-t border-border/60 px-5 py-2.5">
        {model.contextK > 0 && (
          <>
            <span className="font-mono text-[11px] tabular text-fg-tertiary">
              {t('pricing.context', {
                value:
                  model.contextK >= 1000
                    ? `${(model.contextK / 1000).toFixed(1)}M`
                    : `${model.contextK}K`,
              })}
            </span>
            <span className="h-3 w-px bg-border" />
          </>
        )}
        <span className="font-mono text-[11px] tabular text-fg-tertiary">
          {t('pricing.ratio', { value: model.ratio })}
        </span>
        <Button
          variant="ghost"
          size="sm"
          className="ml-auto h-7 px-2 text-[11.5px] text-fg-secondary group-hover:text-primary"
          onClick={onUse}
          disabled={maintenance}
          title={maintenance ? t('pricing.status.maintenance') : undefined}
        >
          {t('pricing.use')}
          <ArrowUpRight className="size-3.5" />
        </Button>
      </div>
    </Card>
  )
}