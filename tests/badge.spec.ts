import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { modelBadge } from '../src/badge.js'

test('额度角标按当前档位渲染为本地化短文本', () => {
  const limits = { go: 15, 'go-plus': 60, 'go-teams': 20 }
  assert.deepEqual(modelBadge(limits, undefined, 'go'), {
    text: { en: '$15/mo', zh: '$15/月' },
    tone: 'neutral',
  })
  assert.deepEqual(modelBadge(limits, undefined, 'go-plus'), {
    text: { en: '$60/mo', zh: '$60/月' },
    tone: 'neutral',
  })
  assert.deepEqual(modelBadge(limits, undefined, 'go-teams'), {
    text: { en: '$20/mo', zh: '$20/月' },
    tone: 'neutral',
  })
})

test('免费模型（该档为 null）显示 ∞，缺档时不显示角标', () => {
  assert.deepEqual(modelBadge({ go: null, 'go-plus': null }, undefined, 'go-plus'), {
    text: '∞',
    tone: 'neutral',
  })
  assert.equal(modelBadge({ go: 15 }, undefined, 'go-plus'), undefined, '该档未提供数据时不显示角标')
  assert.equal(modelBadge(undefined, undefined, 'go'), undefined, '没有额度表时不显示角标')
})

test('区域受限模型优先显示 warning 合规角标，不叠加额度', () => {
  const traits = { training: true, zdr: false, limitedRegions: true }
  assert.deepEqual(modelBadge({ go: 60 }, traits, 'go'), {
    text: { zh: '区域受限', en: 'Region-limited' },
    tone: 'warning',
  })
  // 没有额度数据的受限模型同样显示合规角标。
  assert.deepEqual(modelBadge(undefined, { limitedRegions: true }, 'go'), {
    text: { zh: '区域受限', en: 'Region-limited' },
    tone: 'warning',
  })
})

test('只有明确的 limitedRegions=true 才算受限；false 与缺失都不误报', () => {
  assert.deepEqual(modelBadge({ go: 60 }, { limitedRegions: false }, 'go'), {
    text: { en: '$60/mo', zh: '$60/月' },
    tone: 'neutral',
  })
  assert.deepEqual(modelBadge({ go: 60 }, { training: true, zdr: false }, 'go'), {
    text: { en: '$60/mo', zh: '$60/月' },
    tone: 'neutral',
  })
})

test('角标文本是宿主可解析的 LocalizedText：对象必须含 en，键为小写', () => {
  for (const limits of [{ go: 15 }, { go: null }, { go: 0 }]) {
    const badge = modelBadge(limits, undefined, 'go')
    assert.ok(badge)
    if (typeof badge.text !== 'string') {
      assert.equal(typeof badge.text.en, 'string', '翻译对象必须包含 en')
      for (const key of Object.keys(badge.text)) assert.equal(key, key.toLowerCase(), '语言键应为小写')
      assert.ok(Object.keys(badge.text).length >= 1)
    }
  }
})

/**
 * 最小模型元数据：适配器 listModels 只读 id/name/input，其余字段给足以通过宿主类型。
 * @param id - 模型 id。
 * @returns 可用于构造目录快照的模型。
 */
function snapshotModel(id: string) {
  return {
    id, name: id, api: 'openai-completions' as const, provider: 'opencode-go-live',
    baseUrl: 'https://example.test/v1', reasoning: false, input: ['text' as const],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 8192, maxTokens: 1024,
  }
}

test('适配器 listModels 为模型附加官方 badge，档位变化后重新读取', async () => {
  const { createDynamicAdapter, ROUTE_ID } = await import('../src/provider.js')
  let plan: 'go' | 'go-plus' = 'go'
  let snapshot: import('../src/store.js').CatalogSnapshot = {
    version: 1, checkedAt: new Date(0).toISOString(), models: [snapshotModel('kimi')], diagnostics: [],
    limits: { kimi: { go: 15, 'go-plus': 60 } },
    traits: { kimi: { limitedRegions: false } },
  }
  const adapter = createDynamicAdapter(
    () => snapshot,
    async () => 'test-key',
    {},
    model => modelBadge(snapshot.limits?.[model.id], snapshot.traits?.[model.id], plan),
  )
  const first = await adapter.listModels(ROUTE_ID)
  assert.equal(first.length, 1)
  assert.deepEqual(first[0]?.badge, { text: { en: '$15/mo', zh: '$15/月' }, tone: 'neutral' })

  // 切到 Plus 档：下一次目录读取得到新额度的角标，无需重启。
  plan = 'go-plus'
  assert.deepEqual((await adapter.listModels(ROUTE_ID))[0]?.badge, {
    text: { en: '$60/mo', zh: '$60/月' }, tone: 'neutral',
  })

  // 目录刷新后受限模型改成 warning 角标，优先于额度。
  snapshot = {
    ...snapshot,
    traits: { kimi: { limitedRegions: true } },
  }
  assert.deepEqual((await adapter.listModels(ROUTE_ID))[0]?.badge, {
    text: { zh: '区域受限', en: 'Region-limited' }, tone: 'warning',
  })
})

test('没有额度/属性数据的旧快照不附加 badge，适配器照常列出模型', async () => {
  const { createDynamicAdapter, ROUTE_ID } = await import('../src/provider.js')
  const snapshot: import('../src/store.js').CatalogSnapshot = {
    version: 1, checkedAt: new Date(0).toISOString(), models: [snapshotModel('kimi')], diagnostics: [],
  }
  const adapter = createDynamicAdapter(
    () => snapshot,
    async () => 'test-key',
    {},
    model => modelBadge(snapshot.limits?.[model.id], snapshot.traits?.[model.id], 'go'),
  )
  const models = await adapter.listModels(ROUTE_ID)
  assert.equal(models.length, 1)
  assert.equal('badge' in (models[0] ?? {}), false, '无展示数据时不应带 badge 字段')
})

test('badge 解析函数抛错时只放弃角标，模型列表仍返回', async () => {
  const { createDynamicAdapter, ROUTE_ID } = await import('../src/provider.js')
  const snapshot: import('../src/store.js').CatalogSnapshot = {
    version: 1, checkedAt: new Date(0).toISOString(), models: [snapshotModel('kimi')], diagnostics: [],
  }
  const adapter = createDynamicAdapter(
    () => snapshot,
    async () => 'test-key',
    {},
    () => { throw new Error('badge resolver failed') },
  )
  const models = await adapter.listModels(ROUTE_ID)
  assert.deepEqual(models.map(model => model.id), ['kimi'])
  assert.equal(models[0]?.badge, undefined)
})

test('createDynamicAdapter 不传 badge 解析器时保持宿主原始行为', async () => {
  const { createDynamicAdapter, ROUTE_ID } = await import('../src/provider.js')
  const snapshot: import('../src/store.js').CatalogSnapshot = {
    version: 1, checkedAt: new Date(0).toISOString(), models: [snapshotModel('kimi')], diagnostics: [],
  }
  const adapter = createDynamicAdapter(() => snapshot, async () => 'test-key')
  const models = await adapter.listModels(ROUTE_ID)
  assert.deepEqual(models.map(model => model.id), ['kimi'])
  assert.equal(models[0]?.badge, undefined)
})
