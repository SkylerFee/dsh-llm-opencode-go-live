import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Api, Model } from '@earendil-works/pi-ai'
import { diffCatalogs } from '../src/diff.js'
import type { CatalogSnapshot } from '../src/store.js'

/** 构造一个只带被比较字段的模型。 */
function model(id: string, overrides: Partial<Model<Api>> = {}): Model<Api> {
  return {
    id, name: id, provider: 'opencode-go-live', api: 'openai-completions',
    baseUrl: 'https://opencode.ai/zen/go/v1', reasoning: false, input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 1_000, maxTokens: 100, ...overrides,
  } as Model<Api>
}

/** 构造只含给定模型的最小快照。 */
function snapshot(...models: Model<Api>[]): CatalogSnapshot {
  return { version: 1, checkedAt: new Date(0).toISOString(), models, diagnostics: [] }
}

test('没有上一份快照时全部模型算新增', () => {
  const diff = diffCatalogs(undefined, snapshot(model('a'), model('b')))
  assert.deepEqual(diff.added, ['a', 'b'])
  assert.deepEqual(diff.removed, [])
  assert.deepEqual(diff.updated, [])
})

test('区分新增、移除与资料更新', () => {
  const diff = diffCatalogs(
    snapshot(model('keep'), model('gone'), model('change')),
    snapshot(model('keep'), model('added'), model('change', { contextWindow: 2_000 })),
  )
  assert.deepEqual(diff.added, ['added'])
  assert.deepEqual(diff.removed, ['gone'])
  assert.deepEqual(diff.updated, ['change'])
})

test('每个影响调用或展示的字段变化都计为更新', () => {
  // 与 sameModel 的字段清单一一对应：漏掉任何一个都会让界面显示「已是最新」。
  const cases: [string, Partial<Model<Api>>][] = [
    ['name', { name: 'renamed' }],
    ['api', { api: 'anthropic-messages' }],
    ['baseUrl', { baseUrl: 'https://example.test/moved' }],
    ['reasoning', { reasoning: true }],
    ['contextWindow', { contextWindow: 2_000 }],
    ['maxTokens', { maxTokens: 200 }],
    ['input', { input: ['text', 'image'] }],
    ['thinkingLevelMap', { thinkingLevelMap: { high: 'high' } }],
    ['compat', { compat: { supportsStore: false } }],
  ]
  for (const [field, change] of cases) {
    const diff = diffCatalogs(snapshot(model('m')), snapshot(model('m', change)))
    assert.deepEqual(diff.updated, ['m'], `${field} 变化应计为更新`)
  }
})

test('顺序不影响判定：同一批模型换个顺序仍是空变化', () => {
  // 比较以 model id 为键，不依赖数组顺序——排序配置改变时不应产生假的「更新」。
  const diff = diffCatalogs(
    snapshot(model('a'), model('b')),
    snapshot(model('b'), model('a')),
  )
  assert.deepEqual(diff, { added: [], removed: [], updated: [] })
})

test('cost 恒为零，不参与比较', () => {
  const diff = diffCatalogs(
    snapshot(model('m')),
    snapshot(model('m', { cost: { input: 9, output: 9, cacheRead: 9, cacheWrite: 9 } })),
  )
  assert.deepEqual(diff.updated, [])
})
