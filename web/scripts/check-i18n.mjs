#!/usr/bin/env node
/**
 * 静态校验 i18n key：
 * 1) zh-CN 与 en-US 各命名空间 key 完全对齐；
 * 2) 源码里字面量 t('...') 的 key 都能在对应命名空间找到。
 * 动态 key（t(item.labelKey) / 模板字符串）跳过，由开发期 missingKeyHandler 兜底。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const srcDir = join(root, 'src')
const localesDir = join(srcDir, 'i18n', 'locales')
const languages = ['zh-CN', 'en-US']
const namespaces = ['common', 'user', 'admin']

function flatten(value, prefix = '') {
  return Object.entries(value).flatMap(([key, child]) =>
    child && typeof child === 'object' && !Array.isArray(child)
      ? flatten(child, `${prefix}${key}.`)
      : [`${prefix}${key}`],
  )
}

const catalog = {}
const problems = []

for (const language of languages) {
  catalog[language] = {}
  for (const namespace of namespaces) {
    const file = join(localesDir, language, `${namespace}.json`)
    try {
      catalog[language][namespace] = new Set(
        flatten(JSON.parse(readFileSync(file, 'utf8'))),
      )
    } catch (error) {
      problems.push(`无法读取 ${relative(root, file)}: ${error.message}`)
      catalog[language][namespace] = new Set()
    }
  }
}

const pluralSuffixes = ['_zero', '_one', '_two', '_few', '_many', '_other', '_interval']

function hasKey(catalogForNs, key) {
  if (!catalogForNs) return false
  if (catalogForNs.has(key)) return true
  // i18next 复数 key：base_one / base_other ...
  return pluralSuffixes.some((suffix) => catalogForNs.has(`${key}${suffix}`))
}

// 语言间 key 对齐
for (const namespace of namespaces) {
  const zh = catalog['zh-CN'][namespace]
  const en = catalog['en-US'][namespace]
  for (const key of zh) {
    if (!hasKey(en, key)) problems.push(`en-US/${namespace} 缺少 key: ${key}`)
  }
  for (const key of en) {
    if (!hasKey(zh, key)) problems.push(`zh-CN/${namespace} 缺少 key: ${key}`)
  }
}

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      if (entry === 'i18n' || entry === 'node_modules') continue
      walk(full, files)
    } else if (/\.(ts|tsx)$/.test(entry)) {
      files.push(full)
    }
  }
  return files
}

function lineOf(source, index) {
  return source.slice(0, index).split('\n').length
}

let checked = 0
for (const file of walk(srcDir)) {
  const source = readFileSync(file, 'utf8')
  if (!source.includes('t(') && !source.includes('.t(')) continue

  const usedNamespaces = new Set(['common'])
  for (const match of source.matchAll(/useTranslation\(\s*(['"])([^'"]+)\1/g)) {
    usedNamespaces.add(match[2])
  }

  for (const match of source.matchAll(/\bt\(\s*(['"])([^'"\n]+)\1/g)) {
    const raw = match[2].trim()
    if (raw === '' || raw.includes('${')) continue
    let namespace
    let key = raw
    if (raw.includes(':')) {
      const [prefix, ...rest] = raw.split(':')
      if (namespaces.includes(prefix)) {
        namespace = prefix
        key = rest.join(':')
      }
    }
    checked++
    const candidates = namespace ? [namespace] : [...usedNamespaces]
    const found = candidates.some((ns) => hasKey(catalog['zh-CN'][ns], key))
    if (!found) {
      problems.push(
        `${relative(root, file)}:${lineOf(source, match.index)} 未找到 key "${raw}"（查找范围: ${candidates.join(', ')}）`,
      )
    }
  }
}

if (problems.length > 0) {
  console.error(`i18n 检查失败，共 ${problems.length} 个问题：`)
  for (const problem of problems) console.error(`  - ${problem}`)
  process.exit(1)
}

const total = namespaces.reduce((sum, ns) => sum + catalog['zh-CN'][ns].size, 0)
console.log(
  `i18n OK: ${languages.length} 种语言 × ${namespaces.length} 命名空间，${total} 个 key，静态引用 ${checked} 处。`,
)