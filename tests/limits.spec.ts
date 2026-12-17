import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { createLimitsSource, LIMIT_PLANS, parseLimits } from '../src/index.js'

/** 官方响应里单个模型的最小形状（取自实测）。 */
function entry(id: string, usage: unknown): unknown {
  return { id, object: 'model', go: { monthly_usage: usage } }
}

test('解析三档额度：数字、null（不计量）与缺失档位', () => {
  const { limits } = parseLimits({
    object: 'list',
    data: [
      entry('qwen3.8-max', { go: 15, 'go-plus': 60, 'go-teams': 20 }),
      entry('beam-free', { go: null, 'go-plus': null, 'go-teams': null }),
      // 只给了部分档位：缺的档位不应被补成 0。
      entry('partial', { go: 30 }),
    ],
  })
  assert.deepEqual(limits['qwen3.8-max'], { go: 15, 'go-plus': 60, 'go-teams': 20 })
  assert.deepEqual(limits['beam-free'], { go: null, 'go-plus': null, 'go-teams': null })
  assert.deepEqual(limits['partial'], { go: 30 })
  assert.equal('go-plus' in limits['partial']!, false)
})

test('解析宽容：非法值被忽略，结构不符返回空表', () => {
  const { limits } = parseLimits({
    object: 'list',
    data: [
      entry('bad-values', { go: -1, 'go-plus': 'sixty', 'go-teams': Number.NaN }),
      entry('mostly-ok', { go: 15, 'go-plus': Number.POSITIVE_INFINITY }),
      { id: 'no-go', object: 'model' },
      { go: { monthly_usage: { go: 15 } } },
      null,
    ],
  })
  // 全是非法值的条目整条丢弃，不留下空对象。
  assert.equal('bad-values' in limits, false)
  assert.deepEqual(limits['mostly-ok'], { go: 15 })
  assert.equal('no-go' in limits, false)

  for (const broken of [null, undefined, 42, 'text', {}, { data: 'nope' }]) {
    assert.deepEqual(parseLimits(broken), { limits: {}, traits: {} })
  }
})

test('monthly_usage 整体为 null 表示全部档位不计量（免费模型）', () => {
  // 官方对免费模型返回的是 `monthly_usage: null`，而不是三档为 null 的对象。
  // 早期实现把它当"结构不符"跳过，导致免费模型显示横杠而不是 ∞。
  const { limits } = parseLimits({
    object: 'list',
    data: [{ id: 'beam-free', object: 'model', go: { monthly_usage: null } }],
  })
  assert.deepEqual(limits['beam-free'], { go: null, 'go-plus': null, 'go-teams': null })
})

test('缺少 go.monthly_usage 的条目没有额度，但数据属性仍被收集', () => {
  // 额度与属性独立收集：属性不依赖 monthly_usage 的结构，不该被额度异常牵连。
  const { limits, traits } = parseLimits({
    object: 'list',
    data: [
      { id: 'no-usage', object: 'model', go: { training: false } },
      { id: 'ok', object: 'model', go: { monthly_usage: { go: 10 } } },
    ],
  })
  assert.equal('no-usage' in limits, false)
  assert.deepEqual(limits.ok, { go: 10 })
  assert.deepEqual(traits['no-usage'], { training: false })
})

test('三档顺序固定，便于界面稳定展示', () => {
  assert.deepEqual([...LIMIT_PLANS], ['go', 'go-plus', 'go-teams'])
})

test('来源客户端解析成功，非 2xx 抛出（由刷新流程判失败）', async () => {
  const ok = createLimitsSource({
    fetch: (async () => new Response(JSON.stringify({
      object: 'list',
      data: [entry('m', { go: 15, 'go-plus': 60, 'go-teams': 20 })],
    }), { status: 200 })) as typeof globalThis.fetch,
  })
  assert.deepEqual(await ok.fetchLimits(new AbortController().signal), {
    limits: { m: { go: 15, 'go-plus': 60, 'go-teams': 20 } },
    traits: {},
  })

  const failing = createLimitsSource({
    fetch: (async () => new Response('boom', { status: 503 })) as typeof globalThis.fetch,
  })
  await assert.rejects(() => failing.fetchLimits(new AbortController().signal), /503/)
})

test('默认端点指向官方 inference 明细表', async () => {
  let seen: string | undefined
  const source = createLimitsSource({
    fetch: (async (input: unknown) => {
      seen = String(input)
      return new Response(JSON.stringify({ data: [] }), { status: 200 })
    }) as typeof globalThis.fetch,
  })
  await source.fetchLimits(new AbortController().signal)
  assert.equal(seen, 'https://opencode.ai/inference/go/v1/models')
})

test('额度端点失败时整次刷新失败，并保留上一份完整快照', async () => {
  const { OpenCodeGoLiveRuntime } = await import('../src/index.js')
  const { resolveConfig } = await import('../src/config.js')
  const { MemoryCatalogStore } = await import('../src/store.js')
  const { transformProvider } = await import('../src/transform.js')

  const previous = {
    version: 1 as const,
    checkedAt: new Date(0).toISOString(),
    models: transformProvider({ models: { keep: { tool_call: true, limit: { context: 1_000, output: 100 } } } }).models,
    diagnostics: [],
    limits: { keep: { go: 15, 'go-plus': 60, 'go-teams': 20 } },
    traits: { keep: { limitedRegions: true } },
  }
  const store = new MemoryCatalogStore()
  await store.save(previous)
  const warnings: string[] = []
  const runtime = new OpenCodeGoLiveRuntime({
    config: resolveConfig({ apiKeyEnv: 'K', catalog: { refreshOnStart: false, refreshIntervalMs: 0 } }),
    // 目录这一轮有新模型，但额度端点整个挂掉：两者必须一起成功或一起失败。
    source: { fetchProvider: async () => ({ models: {
      keep: { tool_call: true, limit: { context: 1_000, output: 100 } },
      added: { tool_call: true, limit: { context: 2_000, output: 200 } },
    } }) },
    limits: { fetchLimits: async () => { throw new Error('limits endpoint down') } },
    store,
    logger: { info: () => undefined, warn: (message: string) => { warnings.push(message) }, error: () => undefined },
  })
  try {
    await runtime.start()
    const snapshot = await runtime.refresh()
    assert.equal(snapshot, undefined, '额度失败必须让整次刷新失败')
    // 旧模型、旧额度、旧属性一起原样保留，不出现「模型更新了、额度没有了」的半份快照。
    assert.deepEqual(runtime.getSnapshot(), previous)
    assert.deepEqual(await store.load(), previous)
    assert.ok(warnings.some(line => line.includes('refresh failed')), '失败必须写入警告日志')
    assert.equal(warnings.some(line => line.includes('plan limits unavailable')), false, '不再有只吞额度错误的日志')
  } finally {
    await runtime.dispose()
  }
})

test('目录与额度共享同一个超时预算：预算耗尽时整次刷新失败不留半份快照', async () => {
  const { OpenCodeGoLiveRuntime } = await import('../src/index.js')
  const { resolveConfig } = await import('../src/config.js')
  const { MemoryCatalogStore } = await import('../src/store.js')
  const { transformProvider } = await import('../src/transform.js')

  const previous = {
    version: 1 as const,
    checkedAt: new Date(0).toISOString(),
    models: transformProvider({ models: { keep: { tool_call: true, limit: { context: 1_000, output: 100 } } } }).models,
    diagnostics: [],
    limits: { keep: { go: 15, 'go-plus': 60, 'go-teams': 20 } },
    traits: { keep: { limitedRegions: true } },
  }
  // 可中止的延迟替身，模拟 fetch 对 AbortSignal 的响应。
  const wait = (ms: number, signal: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason) }, { once: true })
  })

  const store = new MemoryCatalogStore()
  await store.save(previous)
  const warnings: string[] = []
  const runtime = new OpenCodeGoLiveRuntime({
    config: resolveConfig({ apiKeyEnv: 'K', catalog: {
      refreshOnStart: false, refreshIntervalMs: 0, refreshTimeoutMs: 200,
    } }),
    source: { fetchProvider: async signal => {
      await wait(150, signal)
      return { models: { keep: { tool_call: true, limit: { context: 1_000, output: 100 } } } }
    } },
    limits: { fetchLimits: async signal => {
      await wait(100, signal)
      return { limits: { keep: { go: 99 } }, traits: {} }
    } },
    store,
    logger: { info: () => undefined, warn: (message: string) => { warnings.push(message) }, error: () => undefined },
  })
  try {
    await runtime.start()
    // 目录 150ms 成功，但额度还要 100ms：合计 250ms 超出共享的 200ms 预算，额度被同一信号中止。
    const snapshot = await runtime.refresh()
    assert.equal(snapshot, undefined, '共享预算耗尽时整次刷新失败')
    assert.deepEqual(runtime.getSnapshot(), previous, '旧快照（含额度与属性）必须整体保留')
    assert.deepEqual(await store.load(), previous, '存储中也不得写入半份快照')
    assert.ok(warnings.some(line => line.includes('refresh failed')), '失败必须写入警告日志')
  } finally {
    await runtime.dispose()
  }
})

test('额度响应没有可识别数据时整次刷新失败，并保留上一份完整快照', async () => {
  const { OpenCodeGoLiveRuntime } = await import('../src/index.js')
  const { resolveConfig } = await import('../src/config.js')
  const { MemoryCatalogStore } = await import('../src/store.js')
  const { transformProvider } = await import('../src/transform.js')

  const previous = {
    version: 1 as const,
    checkedAt: new Date(0).toISOString(),
    models: transformProvider({ models: { keep: { tool_call: true, limit: { context: 1_000, output: 100 } } } }).models,
    diagnostics: [],
    limits: { keep: { go: 15 } },
    traits: { keep: { limitedRegions: true } },
  }
  const store = new MemoryCatalogStore()
  await store.save(previous)
  const runtime = new OpenCodeGoLiveRuntime({
    config: resolveConfig({ apiKeyEnv: 'K', catalog: { refreshOnStart: false, refreshIntervalMs: 0 } }),
    source: { fetchProvider: async () => ({ models: {
      keep: { tool_call: true, limit: { context: 1_000, output: 100 } },
      added: { tool_call: true, limit: { context: 2_000, output: 200 } },
    } }) },
    // 字段改名或端点改版时的典型结果：HTTP 200 但解析不出任何额度/属性。
    limits: { fetchLimits: async () => ({ limits: {}, traits: {} }) },
    store,
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
  })
  try {
    await runtime.start()
    assert.equal(await runtime.refresh(), undefined, '空额度结果按失败处理')
    assert.deepEqual(runtime.getSnapshot(), previous)
    assert.deepEqual(await store.load(), previous)
  } finally {
    await runtime.dispose()
  }
})

test('共享预算内目录与额度一起成功并一并发布', async () => {
  const { OpenCodeGoLiveRuntime } = await import('../src/index.js')
  const { resolveConfig } = await import('../src/config.js')
  const { MemoryCatalogStore } = await import('../src/store.js')

  const wait = (ms: number, signal: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason) }, { once: true })
  })
  const runtime = new OpenCodeGoLiveRuntime({
    config: resolveConfig({ apiKeyEnv: 'K', catalog: {
      refreshOnStart: false, refreshIntervalMs: 0, refreshTimeoutMs: 500,
    } }),
    source: { fetchProvider: async signal => {
      await wait(20, signal)
      return { models: { keep: { tool_call: true, limit: { context: 1_000, output: 100 } } } }
    } },
    limits: { fetchLimits: async signal => {
      await wait(20, signal)
      return { limits: { keep: { go: 15 } }, traits: { keep: { limitedRegions: true } } }
    } },
    store: new MemoryCatalogStore(),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
  })
  try {
    const snapshot = await runtime.refresh()
    assert.ok(snapshot !== undefined, '预算内必须成功')
    assert.deepEqual(snapshot?.limits, { keep: { go: 15 } })
    assert.deepEqual(snapshot?.traits, { keep: { limitedRegions: true } })
  } finally {
    await runtime.dispose()
  }
})

test('额度成功时随快照发布，并可在恢复后读回', async () => {
  const { OpenCodeGoLiveRuntime } = await import('../src/index.js')
  const { resolveConfig } = await import('../src/config.js')
  const { MemoryCatalogStore } = await import('../src/store.js')

  const store = new MemoryCatalogStore()
  const runtime = new OpenCodeGoLiveRuntime({
    config: resolveConfig({ apiKeyEnv: 'K', catalog: { refreshOnStart: false, refreshIntervalMs: 0 } }),
    source: { fetchProvider: async () => ({ models: { keep: { tool_call: true, limit: { context: 1_000, output: 100 } } } }) },
    limits: { fetchLimits: async () => ({
      limits: { keep: { go: 15, 'go-plus': 60, 'go-teams': 20 } },
      traits: { keep: { limitedRegions: true } },
    }) },
    store,
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
  })
  try {
    const snapshot = await runtime.refresh()
    assert.deepEqual(snapshot?.limits, { keep: { go: 15, 'go-plus': 60, 'go-teams': 20 } })
    assert.deepEqual(snapshot?.traits, { keep: { limitedRegions: true } })

    // 恢复路径也要带回额度，否则重启后界面会丢这一列。
    const restored = await new OpenCodeGoLiveRuntime({
      config: resolveConfig({ apiKeyEnv: 'K', catalog: { refreshOnStart: false, refreshIntervalMs: 0 } }),
      source: { fetchProvider: async () => ({ models: {} }) },
      store,
      logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    }).start().then(() => store.load())
    assert.deepEqual(restored?.limits, { keep: { go: 15, 'go-plus': 60, 'go-teams': 20 } })
    // 属性同样要跨重启恢复，否则界面上的标识会消失。
    assert.deepEqual(restored?.traits, { keep: { limitedRegions: true } })
  } finally {
    await runtime.dispose()
  }
})

test('数据属性解析：training / zdr / limited_regions 三个字段', () => {
  const { traits } = parseLimits({
    object: 'list',
    data: [
      // 受限且用于训练的贡献者模型
      { id: 'muse', object: 'model', go: {
        monthly_usage: { go: 60 }, training: true, zdr: false, limited_regions: true,
      } },
      // 普通付费模型：不训练、零保留、无区域限制
      { id: 'kimi', object: 'model', go: {
        monthly_usage: { go: 60 }, training: false, zdr: true, limited_regions: false,
      } },
    ],
  })
  assert.deepEqual(traits.muse, { training: true, zdr: false, limitedRegions: true })
  assert.deepEqual(traits.kimi, { training: false, zdr: true, limitedRegions: false })
})

test('数据属性只采纳真正的布尔值，缺失或类型不符时不记录', () => {
  // 「未知」与「明确为 false」语义不同：界面必须能区分，不能把 null 当成 false。
  const { traits } = parseLimits({
    object: 'list',
    data: [
      { id: 'partial', object: 'model', go: { monthly_usage: { go: 10 }, training: true } },
      { id: 'wrong-type', object: 'model', go: { monthly_usage: { go: 10 }, zdr: 'yes', limited_regions: 1 } },
      { id: 'null-fields', object: 'model', go: { monthly_usage: { go: 10 }, training: null } },
    ],
  })
  assert.deepEqual(traits.partial, { training: true })
  assert.equal('wrong-type' in traits, false, '非布尔值不应被采纳')
  assert.equal('null-fields' in traits, false, 'null 不等于 false')
})

test('额度结构异常时，数据属性仍然被收集', () => {
  // 两个来源独立：monthly_usage 坏掉不该连带丢掉区域受限标识。
  const { limits, traits } = parseLimits({
    object: 'list',
    data: [
      { id: 'bad-usage', object: 'model', go: { monthly_usage: 'broken', limited_regions: true } },
    ],
  })
  assert.equal('bad-usage' in limits, false)
  assert.deepEqual(traits['bad-usage'], { limitedRegions: true })
})

test('没有 go 对象的条目既不产出额度也不产出属性', () => {
  const { limits, traits } = parseLimits({
    object: 'list',
    data: [
      { id: 'no-go', object: 'model' },
      { id: 'go-not-object', object: 'model', go: 'nope' },
    ],
  })
  assert.deepEqual(limits, {})
  assert.deepEqual(traits, {})
})

