import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import zhCN from './locales/zh-CN/common.json'

/**
 * M1：zh-CN 为源语言，命名空间按 common / user / admin 规划。
 * 当前 UI 骨架统一走 common；页面内业务文案随后端落地迁入对应命名空间。
 */
void i18n.use(initReactI18next).init({
  resources: {
    'zh-CN': { common: zhCN },
  },
  lng: 'zh-CN',
  fallbackLng: 'zh-CN',
  defaultNS: 'common',
  interpolation: { escapeValue: false },
  returnNull: false,
})

export default i18n