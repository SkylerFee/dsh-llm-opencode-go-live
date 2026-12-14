import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { opencodeGoProvider } from '@earendil-works/pi-ai/providers/opencode-go'
import { OpenCodeGoLiveRuntime } from '../src/index.js'
import { resolveConfig } from '../src/config.js'
import { createDynamicAdapter, createDynamicProvider, ROUTE_ID } from '../src/provider.js'
import { OPEN_CODE_GO_POLICIES } from '../src/policy.js'
import type { SourceProvider } from '../src/source.js'
import { MemoryCatalogStore } from '../src/store.js'
import { transformProvider } from '../src/transform.js'

test('远端目录决定成员，未知模型使用通用协议策略', () => {
  const result = transformProvider({
    models: {
      'deepseek-v4-flash': {
        name: 'DeepSeek V4 Flash',
        tool_call: true,
        reasoning: true,
        limit: { context: 128_000, output: 8_192 },
        modalities: { input: ['text', 'image'] },
      },
      'future-model': { tool_call: true, limit: { context: 1, output: 1 } },
      'broken-model': { tool_call: true },
      'removed-model': { tool_call: true, status: 'deprecated', limit: { context: 1, output: 1 } },
    },
  })
  assert.equal(result.models.length, 2)
  assert.equal(result.models[0]?.api, 'openai-completions')
  // 该 id 不在 pi-ai 当前模型表里，走默认策略；默认策略不声明 input，
  // 因此来源声明的输入模态被完整保留（策略表不越权收窄来源能力）。
  assert.deepEqual(result.models[0]?.input, ['text', 'image'])
  assert.equal(result.models[1]?.id, 'future-model')
  assert.equal(result.models[1]?.api, 'openai-completions')
  // 默认策略同样不声明 input，来源也没声明，于是退化为纯文本。
  assert.deepEqual(result.models[1]?.input, ['text'])
  assert.deepEqual(result.diagnostics.map(item => item.code), ['INVALID_LIMIT', 'DEPRECATED_MODEL'])
})

test('使用 pi-ai 策略基线保留三类 OpenCode Go 协议', () => {
  const result = transformProvider({
    models: {
      'gpt-5.6-luna': { tool_call: true, limit: { context: 100, output: 10 }, modalities: { input: ['text'] } },
      'minimax-m3': { tool_call: true, limit: { context: 100, output: 10 }, modalities: { input: ['text'] } },
      'qwen3.8-flash': { tool_call: true, limit: { context: 100, output: 10 }, modalities: { input: ['text'] } },
    },
  })
  assert.deepEqual(result.models.map(model => [model.id, model.api]), [
    ['gpt-5.6-luna', 'openai-responses'],
    ['minimax-m3', 'anthropic-messages'],
    ['qwen3.8-flash', 'anthropic-messages'],
  ])
})

test('策略表收录 pi-ai 模型表里出现的每一种协议', async () => {
  // 这条用例锁住「策略表跟随 pi-ai 演进」这个契约。插件曾把协议清单硬编码成三种，
  // 而 pi-ai 1.9.0 引入了 google-generative-ai，导致该协议的模型被静默降级到
  // 通用 Completions 并指向错误端点——目录照常显示，请求却发错了地方。
  const modelApis = new Set(opencodeGoProvider().getModels().map(model => model.api))
  const policyApis = new Set(Object.values(OPEN_CODE_GO_POLICIES).map(policy => policy.api))
  for (const api of modelApis) {
    assert.ok(policyApis.has(api), `pi-ai 模型表声明了协议 ${api}，策略表却没有收录它`)
  }
})

test('转换阶段保留来源顺序，排序交给运行时', () => {
  // 排序需要额度表（按额度排序），而额度在运行时才与目录汇合，因此转换阶段
  // 不能排。这里锁住这一分工：谁把排序塞回 transform，此用例就会失败。
  const result = transformProvider({
    models: {
      'zeta-model': { name: 'zeta', tool_call: true, limit: { context: 100, output: 10 } },
      'Alpha-model': { name: 'Alpha', tool_call: true, limit: { context: 100, output: 10 } },
    },
  })
  assert.deepEqual(result.models.map(model => model.id), ['zeta-model', 'Alpha-model'])
})

test('动态 Provider 复用 pi-ai 的请求实现', () => {
  const result = transformProvider({
    models: {
      'deepseek-v4-flash': { tool_call: true, limit: { context: 100, output: 10 }, modalities: { input: ['text'] } },
    },
  })
  const provider = createDynamicProvider(result.models)
  assert.equal(provider.id, 'opencode-go-live')
  assert.equal(provider.getModels().length, 1)
  assert.equal(typeof provider.stream, 'function')
  assert.equal(typeof provider.streamSimple, 'function')
})

test('三种协议请求都携带稳定的 OpenCode 会话标识', async () => {
  const models = transformProvider({ models: {
    'deepseek-v4-flash': { tool_call: true, limit: { context: 100, output: 10 } },
    'gpt-5.6-luna': { tool_call: true, limit: { context: 100, output: 10 } },
    'minimax-m3': { tool_call: true, limit: { context: 100, output: 10 } },
  } }).models
  const provider = createDynamicProvider(models)
  for (const model of models) {
    let session: string | null = null
    const fetch: typeof globalThis.fetch = async (input, init) => {
      session = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
        .get('x-opencode-session')
      return new Response('{"error":{"message":"fixture refusal"}}', {
        status: 400, headers: { 'content-type': 'application/json' },
      })
    }
    try {
      for await (const _event of provider.streamSimple(model, {
        messages: [{ role: 'user', content: 'hello', timestamp: 0 }],
      }, { apiKey: 'test-key', sessionId: 'session-123', maxRetries: 0, fetch })) { /* 响应仅用于检查请求头。 */ }
    } catch (error) {
      assert.ok(error instanceof Error)
    }
    assert.equal(session, 'session-123', model.api)
  }
})

test('成功刷新后动态目录可以新增和移除模型', async () => {
  let source: SourceProvider = {
    models: { 'old-model': { tool_call: true, limit: { context: 100, output: 10 } } },
  }
  let updates = 0
  const runtime = new OpenCodeGoLiveRuntime({
    config: resolveConfig({ apiKeyEnv: 'OPENCODE_API_KEY', catalog: { refreshOnStart: false, refreshIntervalMs: 0 } }),
    source: { fetchProvider: async () => source },
    store: new MemoryCatalogStore(),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    onCatalogUpdated: () => { updates += 1 },
  })
  const adapter = createDynamicAdapter(() => runtime.getSnapshot(), async () => 'test-key')

  await runtime.refresh()
  assert.deepEqual((await adapter.listModels(ROUTE_ID)).map(model => model.id), ['old-model'])
  assert.equal(updates, 1)
  source = { models: { 'new-model': { tool_call: true, limit: { context: 100, output: 10 } } } }
  await runtime.refresh()
  assert.deepEqual((await adapter.listModels(ROUTE_ID)).map(model => model.id), ['new-model'])
  assert.equal(updates, 2)
  source = {}
  await runtime.refresh()
  assert.deepEqual((await adapter.listModels(ROUTE_ID)).map(model => model.id), ['new-model'])
  assert.equal(updates, 2)
  source = { models: {} }
  await runtime.refresh()
  assert.deepEqual((await adapter.listModels(ROUTE_ID)).map(model => model.id), [])
  assert.equal(updates, 3)
  await runtime.dispose()
})

test('卸载中止进行中的刷新且不发布卸载后的目录', async () => {
  let release: ((provider: SourceProvider) => void) | undefined
  let signal: AbortSignal | undefined
  const runtime = new OpenCodeGoLiveRuntime({
    config: resolveConfig({ apiKeyEnv: 'OPENCODE_API_KEY', catalog: { refreshOnStart: false, refreshIntervalMs: 0 } }),
    source: { fetchProvider: async received => {
      signal = received
      return new Promise<SourceProvider>(resolve => { release = resolve })
    } },
    store: new MemoryCatalogStore(),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
  })
  const refresh = runtime.refresh()
  const disposing = runtime.dispose()
  assert.equal(signal?.aborted, true)
  assert.ok(release)
  release({ models: { late: { tool_call: true, limit: { context: 100, output: 10 } } } })
  await disposing
  assert.equal(await refresh, undefined)
  assert.equal(runtime.getSnapshot(), undefined)
  assert.equal(await runtime.refresh(), undefined)
})

test('协议分组自洽时不产生分组诊断', () => {
  const result = transformProvider({
    models: {
      'gpt-5.6-luna': { tool_call: true, limit: { context: 100, output: 10 } },
      'minimax-m3': { tool_call: true, limit: { context: 100, output: 10 } },
      'unknown-model': { tool_call: true, limit: { context: 100, output: 10 } },
    },
  })
  assert.deepEqual(result.diagnostics, [])
  // 同一协议只应落到一个端点，否则说明策略表把同组模型拆到了不同上游。
  const perApi = new Map<string, Set<string>>()
  for (const model of result.models) {
    const set = perApi.get(model.api) ?? new Set<string>()
    set.add(model.baseUrl)
    perApi.set(model.api, set)
  }
  for (const [api, urls] of perApi) assert.equal(urls.size, 1, `${api} 不应有多个端点`)
})
