import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { BookOpen, KeyRound, Radio, Terminal } from 'lucide-react'
import { PageHeader } from '@/components/shared/page-header'
import { CopyButton } from '@/components/shared/copy-button'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { endpoints } from '@/lib/api'
import { toPricingModel } from '@/lib/adapters'
import { formatUSD } from '@/lib/format'

// 用当前访问的域名生成示例，避免把生产地址写死进构建产物（自部署时会误导用户）。
const ORIGIN = typeof window === 'undefined' ? '' : window.location.origin
const BASE_URL = `${ORIGIN}/v1`

const curlExample = `curl ${BASE_URL}/chat/completions \\
  -H "Authorization: Bearer $YUKI_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "model": "gpt-4o",
    "messages": [{"role": "user", "content": "Hello"}],
    "stream": true
  }'`

const openaiExample = `from openai import OpenAI

client = OpenAI(
    api_key="sk-yuki-...",
    base_url="${BASE_URL}",
)

resp = client.chat.completions.create(
    model="gpt-4o",
    messages=[{"role": "user", "content": "Hello"}],
)
print(resp.choices[0].message.content)`

const anthropicExample = `from anthropic import Anthropic

client = Anthropic(
    api_key="sk-yuki-...",
    base_url="${ORIGIN}",
)

msg = client.messages.create(
    model="claude-sonnet-4",
    max_tokens=1024,
    messages=[{"role": "user", "content": "Hello"}],
)
print(msg.content[0].text)`

export function DocsPage() {
  const { t } = useTranslation('user')
  const pricingQuery = useQuery({
    queryKey: ['pricing', 'public'],
    queryFn: endpoints.publicPricing,
    staleTime: 60_000,
  })
  const models = (pricingQuery.data?.items ?? [])
    .filter((item) => item.enabled)
    .map((item) => toPricingModel(item))

  return (
    <>
      <PageHeader
        title={t('docs.title')}
        description={t('docs.description')}
        eyebrow={
          <span className="flex items-center gap-1.5">
            <BookOpen className="size-3.5" />
            {t('docs.eyebrow')}
          </span>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Card className="p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-[17px] font-semibold text-fg">
                {t('docs.quickStart.title')}
              </h2>
              <p className="mt-1 text-[12.5px] leading-relaxed text-fg-secondary">
                {t('docs.quickStart.description')}
              </p>
            </div>
            <Terminal className="size-5 text-primary" />
          </div>

          <div className="mt-5 flex items-center gap-2 rounded-control border border-border/70 bg-bg-input/60 px-3 py-2.5">
            <span className="text-[10.5px] uppercase tracking-wide text-fg-tertiary">Base URL</span>
            <code className="flex-1 truncate font-mono text-[12px] text-fg">{BASE_URL}</code>
            <CopyButton value={BASE_URL} label={t('docs.quickStart.copyBase')} />
          </div>

          <div className="mt-4 overflow-hidden rounded-control border border-border/70 bg-bg-input/80">
            <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
              <span className="font-mono text-[11px] text-fg-tertiary">cURL</span>
              <CopyButton value={curlExample} label={t('docs.quickStart.copyCode')} />
            </div>
            <pre className="overflow-x-auto p-4 font-mono text-[11.5px] leading-relaxed text-fg-secondary">
              {curlExample}
            </pre>
          </div>
        </Card>

        <Card className="p-6">
          <div className="flex items-center gap-2">
            <KeyRound className="size-4 text-primary" />
            <h2 className="text-[15px] font-semibold text-fg">{t('docs.auth.title')}</h2>
          </div>
          <p className="mt-2 text-[12.5px] leading-relaxed text-fg-secondary">
            {t('docs.auth.description')}
          </p>
          <div className="mt-4 space-y-2">
            <div className="rounded-control border border-border/60 bg-bg-input/60 px-3 py-2.5">
              <div className="text-[10.5px] text-fg-tertiary">Authorization</div>
              <code className="font-mono text-[11.5px] text-fg-secondary">
                Bearer sk-yuki-xxxxxxxx
              </code>
            </div>
            <div className="rounded-control border border-border/60 bg-bg-input/60 px-3 py-2.5">
              <div className="text-[10.5px] text-fg-tertiary">Anthropic SDK</div>
              <code className="font-mono text-[11.5px] text-fg-secondary">
                x-api-key: sk-yuki-xxxxxxxx
              </code>
            </div>
          </div>
          <p className="mt-4 rounded-control bg-primary-subtle/60 px-3 py-2.5 text-[11.5px] leading-relaxed text-fg-secondary">
            {t('docs.auth.hint')}
          </p>
        </Card>
      </div>

      <Card className="mt-4 p-6">
        <div className="flex items-center gap-2">
          <Radio className="size-4 text-primary" />
          <h2 className="text-[15px] font-semibold text-fg">{t('docs.endpoints.title')}</h2>
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          {[
            ['POST', '/v1/chat/completions', 'docs.endpoints.chat'],
            ['POST', '/v1/embeddings', 'docs.endpoints.embeddings'],
            ['GET', '/v1/models', 'docs.endpoints.models'],
            ['POST', '/anthropic/v1/messages', 'docs.endpoints.anthropic'],
          ].map(([method, path, key]) => (
            <div
              key={path}
              className="flex items-start gap-3 rounded-control border border-border/60 bg-bg-input/40 px-3.5 py-3"
            >
              <Badge variant={method === 'GET' ? 'info' : 'primary'} size="sm">
                {method}
              </Badge>
              <div className="min-w-0">
                <code className="block truncate font-mono text-[12px] text-fg">{path}</code>
                <p className="mt-1 text-[11.5px] leading-relaxed text-fg-tertiary">
                  {t(key)}
                </p>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="p-6">
          <h2 className="text-[15px] font-semibold text-fg">{t('docs.sdk.title')}</h2>
          <div className="mt-4 overflow-hidden rounded-control border border-border/70 bg-bg-input/80">
            <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
              <span className="font-mono text-[11px] text-fg-tertiary">OpenAI SDK · Python</span>
              <CopyButton value={openaiExample} label={t('docs.quickStart.copyCode')} />
            </div>
            <pre className="overflow-x-auto p-4 font-mono text-[11px] leading-relaxed text-fg-secondary">
              {openaiExample}
            </pre>
          </div>
          <div className="mt-4 overflow-hidden rounded-control border border-border/70 bg-bg-input/80">
            <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
              <span className="font-mono text-[11px] text-fg-tertiary">Anthropic SDK · Python</span>
              <CopyButton value={anthropicExample} label={t('docs.quickStart.copyCode')} />
            </div>
            <pre className="overflow-x-auto p-4 font-mono text-[11px] leading-relaxed text-fg-secondary">
              {anthropicExample}
            </pre>
          </div>
        </Card>

        <Card className="overflow-hidden">
          <div className="px-6 pt-6">
            <h2 className="text-[15px] font-semibold text-fg">{t('docs.models.title')}</h2>
            <p className="mt-1 text-[12.5px] text-fg-secondary">{t('docs.models.description')}</p>
          </div>
          <Table className="mt-3">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>{t('docs.models.model')}</TableHead>
                <TableHead>{t('docs.models.input')}</TableHead>
                <TableHead>{t('docs.models.output')}</TableHead>
                <TableHead className="text-right">{t('docs.models.status')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {models.map((model) => (
                <TableRow key={model.id}>
                  <TableCell className="font-mono text-[12px] text-fg">{model.id}</TableCell>
                  <TableCell className="font-mono text-[12px] tabular text-fg-secondary">
                    {formatUSD(model.inputPrice)} / 1M
                  </TableCell>
                  <TableCell className="font-mono text-[12px] tabular text-fg-secondary">
                    {formatUSD(model.outputPrice)} / 1M
                  </TableCell>
                  <TableCell className="text-right">
                    <Badge
                      variant={model.serviceStatus === 'active' ? 'success' : 'warning'}
                      size="sm"
                    >
                      {model.serviceStatus === 'active'
                        ? t('docs.models.available')
                        : t('docs.models.maintenance')}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      </div>
    </>
  )
}