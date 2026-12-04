import { Component, type ReactNode } from 'react'
import i18n from '@/i18n'
import { Logo } from './logo'
import { Button } from '@/components/ui/button'

interface State {
  error: Error | null
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error('yuki render error', error)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
        <Logo />
        <h1 className="mt-8 text-[22px] font-semibold text-fg">
          {i18n.t('errors.renderTitle')}
        </h1>
        <p className="mt-2 max-w-md text-[13px] leading-relaxed text-fg-secondary">
          {this.state.error.message || i18n.t('errors.renderUnknown')}
        </p>
        <div className="mt-6 flex gap-2">
          <Button variant="secondary" onClick={() => window.location.reload()}>
            {i18n.t('errors.reload')}
          </Button>
          <Button variant="primary" onClick={() => (window.location.href = '/dashboard')}>
            {i18n.t('errors.backToDashboard')}
          </Button>
        </div>
      </div>
    )
  }
}