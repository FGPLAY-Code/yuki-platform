import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import zhCommon from './locales/zh-CN/common.json'
import zhUser from './locales/zh-CN/user.json'
import zhAdmin from './locales/zh-CN/admin.json'
import enCommon from './locales/en-US/common.json'
import enUser from './locales/en-US/user.json'
import enAdmin from './locales/en-US/admin.json'

export const supportedLanguages = ['zh-CN', 'en-US'] as const
export type SupportedLanguage = (typeof supportedLanguages)[number]

const STORAGE_KEY = 'yuki-language'

function isSupported(value: string | null): value is SupportedLanguage {
  return value === 'zh-CN' || value === 'en-US'
}

/** 读取用户上次选择的语言；无记录时以简体中文为源语言。 */
export function storedLanguage(): SupportedLanguage {
  if (typeof localStorage === 'undefined') return 'zh-CN'
  const saved = localStorage.getItem(STORAGE_KEY)
  return isSupported(saved) ? saved : 'zh-CN'
}

/** 切换并持久化语言，同时同步 <html lang> 供 Intl / 无障碍使用。 */
export function applyLanguage(language: SupportedLanguage) {
  void i18n.changeLanguage(language)
  localStorage.setItem(STORAGE_KEY, language)
  document.documentElement.lang = language
}

void i18n.use(initReactI18next).init({
  resources: {
    'zh-CN': { common: zhCommon, user: zhUser, admin: zhAdmin },
    'en-US': { common: enCommon, user: enUser, admin: enAdmin },
  },
  lng: storedLanguage(),
  fallbackLng: 'zh-CN',
  supportedLngs: [...supportedLanguages],
  defaultNS: 'common',
  ns: ['common', 'user', 'admin'],
  interpolation: { escapeValue: false },
  returnNull: false,
  // 开发期把缺失 key 打到控制台，便于双语覆盖率巡检。
  saveMissing: false,
  missingKeyHandler: import.meta.env.DEV
    ? (lngs, ns, key) => {
        console.warn(`[i18n] missing key: ${ns}:${key} (${lngs.join(',')})`)
      }
    : undefined,
})

i18n.on('languageChanged', (language) => {
  document.documentElement.lang = language
})
document.documentElement.lang = i18n.language

export default i18n