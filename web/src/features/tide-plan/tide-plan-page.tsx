import { useTranslation } from 'react-i18next'
import { PageHeader } from '@/components/shared/page-header'

/** Tide Plan（潮汐计划）：订阅套餐页，当前仅占位标题，排版待设计。 */
export function TidePlanPage() {
  const { t } = useTranslation('user')

  return <PageHeader title={t('tidePlan.title')} />
}