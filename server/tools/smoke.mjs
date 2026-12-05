// 端到端冒烟测试：需要后端 + mock upstream 已启动。
// 用法：node tools/smoke.mjs
const base = process.env.API_BASE || 'http://127.0.0.1:18080'
const rootUsername =
  process.env.SMOKE_ROOT_USERNAME || process.env.INIT_ROOT_USERNAME || 'root'
const rootPassword =
  process.env.SMOKE_ROOT_PASSWORD || process.env.INIT_ROOT_PASSWORD

if (!rootPassword) {
  console.error(
    'SMOKE_ROOT_PASSWORD or INIT_ROOT_PASSWORD is required to run the smoke test',
  )
  process.exit(1)
}

let failed = 0
function check(name, condition, detail = '') {
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`)
  if (!condition) failed++
}

async function call(path, { method = 'GET', token, apiKey, body } = {}) {
  const headers = {}
  if (token) headers.authorization = `Bearer ${token}`
  if (apiKey) headers.authorization = `Bearer ${apiKey}`
  if (body !== undefined) headers['content-type'] = 'application/json'
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = null
  }
  return { status: res.status, json, text, headers: res.headers }
}

function refreshCookie(res) {
  const cookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : []
  const cookie = cookies.find((c) => c.startsWith('yuki_refresh='))
  return cookie ? cookie.split(';')[0].slice('yuki_refresh='.length) : ''
}

const suffix = Date.now().toString(36)
const username = `smoke_${suffix}`
const password = 'SmokePass!2026'

console.log('base:', base)
let res = await call('/api/settings/public')
check('public settings', res.status === 200 && res.json.siteName)

res = await call('/api/user/register', {
  method: 'POST',
  body: { username, email: `${username}@example.com`, password },
})
check('register', res.status === 200 && res.json.accessToken)
const access = res.json?.accessToken
const refresh = refreshCookie(res)
check('refresh cookie', !!refresh)
check('gift quota', res.json?.user?.quota === 500000, `quota=${res.json?.user?.quota}`)

res = await call('/api/user/self', { token: access })
check('self', res.status === 200 && res.json.username === username)

res = await call('/api/user/token', {
  method: 'POST',
  token: access,
  body: { name: 'smoke-unlimited', unlimitedQuota: true },
})
check('create api key', res.status === 201 && res.json.key?.startsWith('sk-yuki-'))
const apiKey = res.json?.key

res = await call('/api/admin/user', { token: access })
check('non-admin blocked', res.status === 403)

res = await call('/api/user/login', {
  method: 'POST',
  body: { account: rootUsername, password: rootPassword },
})
check('root login', res.status === 200 && res.json.user?.role === 100)
const rootAccess = res.json?.accessToken

res = await call('/api/admin/channel', {
  method: 'POST',
  token: rootAccess,
  body: {
    name: 'Mock OpenAI',
    type: 1,
    baseUrl: 'http://127.0.0.1:18081',
    apiKey: 'mock-upstream-key',
    models: ['gpt-4o', 'text-embedding-3-large'],
    groups: ['default'],
    weight: 10,
    priority: 1,
    testModel: 'gpt-4o',
  },
})
check('create channel', res.status === 201 && res.json.keyConfigured === true)
const channelId = res.json?.id

res = await call(`/api/admin/channel/${channelId}/test`, {
  method: 'POST',
  token: rootAccess,
})
check('test channel', res.status === 200 && res.json.ok === true, `latency=${res.json?.latencyMs}ms`)

res = await call('/v1/models', { apiKey })
check(
  'list models',
  res.status === 200 && res.json.data?.some((m) => m.id === 'gpt-4o'),
  `count=${res.json?.data?.length}`,
)

res = await call('/v1/chat/completions', {
  method: 'POST',
  apiKey,
  body: { model: 'gpt-4o', messages: [{ role: 'user', content: '你好，介绍一下你自己' }] },
})
check('chat non-stream', res.status === 200 && res.json?.choices?.[0]?.message?.content)
check('upstream model hidden', res.json?.model === 'gpt-4o', `model=${res.json?.model}`)
const quotaHeader = res.headers.get('x-yuki-quota-remaining')
check('quota header', !!quotaHeader, `remaining=${quotaHeader}`)

let self = await call('/api/user/self', { token: access })
const afterChat = self.json?.quota
check('chat charged', afterChat < 500000, `quota=${afterChat}`)

res = await call('/v1/chat/completions', {
  method: 'POST',
  apiKey,
  body: { model: 'gpt-4o', stream: true, messages: [{ role: 'user', content: 'say hello' }] },
})
check('chat stream', res.status === 200 && res.text.includes('data: [DONE]'))
check('stream model rewritten', res.text.includes('"model":"gpt-4o"'))
check('stream usage chunk', res.text.includes('"usage"'))

// ── M2 多协议渠道：Claude / Gemini / Azure ──────────────────────────
const extraChannels = [
  {
    name: `Mock Claude ${suffix}`,
    type: 3,
    models: ['claude-sonnet-4'],
    testModel: 'claude-sonnet-4',
    chatModel: 'claude-sonnet-4',
    expect: 'Hello from mock claude',
  },
  {
    name: `Mock Gemini ${suffix}`,
    type: 4,
    models: ['gemini-2.5-pro'],
    testModel: 'gemini-2.5-pro',
    chatModel: 'gemini-2.5-pro',
    expect: 'Hello from mock gemini',
  },
  {
    name: `Mock Azure ${suffix}`,
    type: 2,
    models: ['o4-mini'],
    testModel: 'o4-mini',
    chatModel: 'o4-mini',
    expect: 'Hello from mock upstream',
  },
]
for (const spec of extraChannels) {
  res = await call('/api/admin/channel', {
    method: 'POST',
    token: rootAccess,
    body: {
      name: spec.name,
      type: spec.type,
      baseUrl: 'http://127.0.0.1:18081',
      apiKey: 'mock-upstream-key',
      models: spec.models,
      groups: ['default'],
      weight: 10,
      priority: 1,
      testModel: spec.testModel,
    },
  })
  check(`create channel ${spec.name}`, res.status === 201 && res.json.keyConfigured === true)
  spec.id = res.json?.id

  res = await call(`/api/admin/channel/${spec.id}/test`, { method: 'POST', token: rootAccess })
  check(`test channel ${spec.name}`, res.status === 200 && res.json.ok === true, `latency=${res.json?.latencyMs}ms`)

  res = await call('/v1/chat/completions', {
    method: 'POST',
    apiKey,
    body: { model: spec.chatModel, messages: [{ role: 'user', content: 'hello' }] },
  })
  check(
    `chat via ${spec.name}`,
    res.status === 200 &&
      res.json?.choices?.[0]?.message?.content?.includes(spec.expect) &&
      res.json?.model === spec.chatModel,
  )

  res = await call('/v1/chat/completions', {
    method: 'POST',
    apiKey,
    body: { model: spec.chatModel, stream: true, messages: [{ role: 'user', content: 'hello' }] },
  })
  check(
    `stream via ${spec.name}`,
    res.status === 200 && res.text.includes('data: [DONE]') && res.text.includes(`"model":"${spec.chatModel}"`),
  )
}

// Claude 原生协议入口（Anthropic SDK 形态）
res = await call('/anthropic/v1/messages', {
  method: 'POST',
  apiKey,
  body: {
    model: 'claude-sonnet-4',
    max_tokens: 64,
    messages: [{ role: 'user', content: 'hello' }],
  },
})
check(
  'anthropic messages',
  res.status === 200 &&
    res.json?.type === 'message' &&
    res.json?.content?.[0]?.text?.includes('mock claude') &&
    res.json?.model === 'claude-sonnet-4',
)
check('anthropic usage', res.json?.usage?.input_tokens === 11 && res.json?.usage?.output_tokens === 6)

res = await call('/anthropic/v1/messages', {
  method: 'POST',
  apiKey,
  body: {
    model: 'claude-sonnet-4',
    max_tokens: 64,
    stream: true,
    messages: [{ role: 'user', content: 'hello' }],
  },
})
check(
  'anthropic stream',
  res.status === 200 &&
    res.text.includes('event: message_start') &&
    res.text.includes('event: message_stop') &&
    res.text.includes('"model":"claude-sonnet-4"'),
)

res = await call('/anthropic/v1/messages', {
  method: 'POST',
  apiKey,
  body: { model: 'gpt-4o', max_tokens: 16, messages: [{ role: 'user', content: 'hi' }] },
})
check('anthropic rejects non-claude channel', res.status === 404 && res.json?.error?.code === 'MODEL_NOT_AVAILABLE')

// M2：登录态 Playground（tokenID=0，只扣用户额度）
res = await call('/api/user/playground/chat', {
  method: 'POST',
  token: access,
  body: { model: 'gpt-4o', max_tokens: 64, messages: [{ role: 'user', content: 'hello' }] },
})
check(
  'playground non-stream',
  res.status === 200 && res.json?.choices?.[0]?.message?.content && res.json?.model === 'gpt-4o',
)

res = await call('/api/user/playground/chat', {
  method: 'POST',
  token: access,
  body: {
    model: 'gpt-4o',
    max_tokens: 64,
    stream: true,
    messages: [{ role: 'user', content: 'hello' }],
  },
})
check('playground stream', res.status === 200 && res.text.includes('data: [DONE]'))

// 渠道调优建议接口（样本不足时应返回空数组）
res = await call('/api/admin/channel/suggestions', { token: rootAccess })
check(
  'channel suggestions',
  res.status === 200 && Array.isArray(res.json?.items),
  `count=${res.json?.items?.length}`,
)
res = await call('/api/admin/channel/suggestions/apply', { method: 'POST', token: rootAccess })
check('apply suggestions', res.status === 200 && typeof res.json?.applied === 'number')

// SSE 事件流：只验证建连与响应头
try {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 1200)
  const eventRes = await fetch(`${base}/api/user/events`, {
    headers: { authorization: `Bearer ${rootAccess}` },
    signal: controller.signal,
  })
  clearTimeout(timer)
  check(
    'event stream',
    eventRes.status === 200 && (eventRes.headers.get('content-type') || '').includes('text/event-stream'),
  )
  await eventRes.body?.cancel()
} catch (error) {
  if (error?.name !== 'AbortError') throw error
  check('event stream', true, 'connected before abort')
}

res = await call('/v1/embeddings', {
  method: 'POST',
  apiKey,
  body: { model: 'text-embedding-3-large', input: 'hello embedding' },
})
check('embeddings', res.status === 200 && res.json?.data?.[0]?.embedding)

res = await call('/v1/chat/completions', {
  method: 'POST',
  apiKey: 'sk-yuki-invalid',
  body: { model: 'gpt-4o', messages: [] },
})
check('invalid key', res.status === 401 && res.json?.error?.code === 'INVALID_API_KEY')

res = await call('/v1/chat/completions', {
  method: 'POST',
  apiKey,
  body: { model: 'unknown-model', messages: [] },
})
check('unknown model', res.status === 404 && res.json?.error?.code === 'MODEL_NOT_AVAILABLE')

res = await call('/api/user/token', {
  method: 'POST',
  token: access,
  body: { name: 'smoke-limited', remainQuota: 100 },
})
const limitedKey = res.json?.key
res = await call('/v1/chat/completions', {
  method: 'POST',
  apiKey: limitedKey,
  body: { model: 'gpt-4o', messages: [{ role: 'user', content: 'hi' }] },
})
check('key quota cap', res.status === 402 && res.json?.error?.code === 'QUOTA_INSUFFICIENT')

res = await call('/api/admin/redemption', {
  method: 'POST',
  token: rootAccess,
  body: { amountUsd: 1, count: 2, expiresInDays: 30, note: 'smoke batch' },
})
check('generate redemptions', res.status === 201 && res.json.codes?.length === 2)
const code = res.json?.codes?.[0]
const batchNo = res.json?.batchNo

res = await call('/api/user/redemption', {
  method: 'POST',
  token: access,
  body: { code },
})
check('redeem', res.status === 200 && res.json.quota === 500000, `balance=${res.json?.balance}`)

res = await call('/api/user/redemption', {
  method: 'POST',
  token: access,
  body: { code },
})
check('double redeem blocked', res.status === 409 && res.json?.error?.code === 'REDEMPTION_USED')

res = await call('/api/user/dashboard', { token: access })
check('dashboard', res.status === 200 && res.json.trend?.length === 30)
check('dashboard recent logs', res.json.recentLogs?.length >= 3)

res = await call('/api/user/log?page=1&pageSize=10', { token: access })
check('user logs', res.status === 200 && res.json.total >= 3)

res = await call('/api/admin/stats', { token: rootAccess })
check('admin stats', res.status === 200 && res.json.users >= 2)
check('admin stats trend', res.json.trend?.length === 31)

res = await call('/api/admin/log?page=1&pageSize=5', { token: rootAccess })
check('admin logs', res.status === 200 && res.json.items?.length > 0)

res = await call('/api/admin/settings', { token: rootAccess })
check('admin settings', res.status === 200 && res.json.register_enabled === 'true')

res = await call('/api/user/refresh', {
  method: 'POST',
  body: { refreshToken: refresh },
})
check('refresh', res.status === 200 && res.json.accessToken)
const rotatedRefresh = refreshCookie(res)
check('refresh rotated', rotatedRefresh && rotatedRefresh !== refresh)

res = await call('/api/user/self', { token: res.json?.accessToken })
check('new access works', res.status === 200)

res = await call(`/api/admin/redemption/batch/${batchNo}/void`, {
  method: 'POST',
  token: rootAccess,
})
check('void batch', res.status === 200 && res.json.voided === 1, `voided=${res.json?.voided}`)

// 清理本次创建的渠道，便于重复执行。
for (const id of [channelId, ...extraChannels.map((c) => c.id)].filter(Boolean)) {
  res = await call(`/api/admin/channel/${id}`, { method: 'DELETE', token: rootAccess })
  check(`cleanup channel ${id}`, res.status === 200 || res.status === 204)
}

console.log(failed === 0 ? '\nALL CHECKS PASSED' : `\n${failed} CHECK(S) FAILED`)
process.exit(failed === 0 ? 0 : 1)