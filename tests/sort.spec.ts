import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Api, Model } from '@earendil-works/pi-ai'
import { DEFAULT_SORT_MODE, isSortMode, resolveSortMode, SORT_MODES, sortModels } from '../src/sort.js'
import type { SortMode } from '../src/sort.js'
import type { LimitTable } from '../src/limits.js'

/** 构造一个只关心 id 与 name 的最小模型，排序只读这两个字段。 */
function model(id: string, name = id): Model<Api> {
  return {
    id, name, provider: 'opencode-go-live', api: 'openai-completions', baseUrl: 'https://example.test',
    reasoning: false, input: ['text'], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 1_000, maxTokens: 100,
  } as Model<Api>
}

/** 排序结果只取 id，便于断言顺序。 */
function ids(models: readonly Model<Api>[]): string[] {
  return models.map(item => item.id)
}

const MODELS = [model('c', 'Charlie'), model('a', 'alpha'), model('b', 'Bravo')]
const LIMITS: LimitTable = { a: { go: 30 }, b: { go: 10 }, c: { go: null } }

test('名称排序忽略大小写，并按方向输出', () => {
  assert.deepEqual(ids(sortModels(MODELS, LIMITS, 'name-asc', 'go')), ['a', 'b', 'c'])
  assert.deepEqual(ids(sortModels(MODELS, LIMITS, 'name-desc', 'go')), ['c', 'b', 'a'])
})

test('名称同名时回退到 id，保证结果稳定', () => {
  const twins = [model('z', 'Same'), model('x', 'Same'), model('y', 'same')]
  // 'Same'/'same' 在 sensitivity:base 下相等，因此全部按 id 排序。
  assert.deepEqual(ids(sortModels(twins, undefined, 'name-asc', 'go')), ['x', 'y', 'z'])
})

test('额度排序按所选档位，免费模型的 null 视为无穷大', () => {
  // c 是 null（免费，界面显示 ∞），因此正序时它排在最后，倒序时排最前。
  assert.deepEqual(ids(sortModels(MODELS, LIMITS, 'quota-asc', 'go')), ['b', 'a', 'c'])
  assert.deepEqual(ids(sortModels(MODELS, LIMITS, 'quota-desc', 'go')), ['c', 'a', 'b'])
})

test('额度排序跟随档位切换，不同档位给出不同顺序', () => {
  const pair = [model('a', 'Alpha'), model('b', 'Bravo')]
  const limits: LimitTable = { a: { go: 10, 'go-plus': 99 }, b: { go: 20, 'go-plus': 1 } }
  assert.deepEqual(ids(sortModels(pair, limits, 'quota-asc', 'go')), ['a', 'b'])
  // 换到 Plus 档后两者的额度大小关系反转，顺序也应反转。
  assert.deepEqual(ids(sortModels(pair, limits, 'quota-asc', 'go-plus')), ['b', 'a'])
})

test('额度未知的模型始终排在最后，正序倒序都一样', () => {
  // b 在该档没有数据：它没有可比较的数值，混在中间会让顺序看起来没有规律。
  const partial: LimitTable = { a: { go: 10 }, c: { go: 20 } }
  assert.deepEqual(ids(sortModels(MODELS, partial, 'quota-asc', 'go')), ['a', 'c', 'b'])
  assert.deepEqual(ids(sortModels(MODELS, partial, 'quota-desc', 'go')), ['c', 'a', 'b'])
})

test('额度表缺失时退化为名称排序，而不是抛错', () => {
  assert.deepEqual(ids(sortModels(MODELS, undefined, 'quota-asc', 'go')), ['a', 'b', 'c'])
  assert.deepEqual(ids(sortModels(MODELS, undefined, 'quota-desc', 'go')), ['a', 'b', 'c'])
})

test('排序不改动入参数组', () => {
  const input = [...MODELS]
  sortModels(input, LIMITS, 'quota-desc', 'go')
  assert.deepEqual(ids(input), ['c', 'a', 'b'])
})

test('排序方式是闭集，非法值明确拒绝', () => {
  assert.deepEqual([...SORT_MODES], ['name-asc', 'name-desc', 'quota-asc', 'quota-desc'])
  assert.equal(DEFAULT_SORT_MODE, 'name-asc')
  assert.equal(resolveSortMode(undefined), 'name-asc')
  for (const mode of SORT_MODES) assert.equal(resolveSortMode(mode), mode)
  assert.equal(isSortMode('quota-desc'), true)
  assert.equal(isSortMode('name'), false)
  assert.throws(
    () => resolveSortMode('by-vibes'),
    (error: unknown) => error instanceof TypeError
      && error.message === 'llm-opencode-go-live: sort must be one of name-asc, name-desc, quota-asc, quota-desc',
  )
})

test('排序保证全序：任一方向都给出同一组模型', () => {
  // 排序只改顺序，不能丢模型或加模型。
  for (const mode of SORT_MODES) {
    const output = sortModels(MODELS, LIMITS, mode as SortMode, 'go')
    assert.equal(output.length, MODELS.length)
    assert.deepEqual(ids(output).sort(), ['a', 'b', 'c'])
  }
})

test('运行时按额度排序发布目录，并在档位变化后改用新档位', async () => {
  const { OpenCodeGoLiveRuntime, resolveConfig, MemoryCatalogStore } = await import('../src/index.js')
  let plan: 'go' | 'go-plus' = 'go'
  const runtime = new OpenCodeGoLiveRuntime({
    config: resolveConfig({ apiKeyEnv: 'K', catalog: { refreshOnStart: false, refreshIntervalMs: 0 } }),
    source: { fetchProvider: async () => ({ models: {
      // 名称顺序与额度顺序刻意相反，才能区分两种排序依据。
      'alpha': { name: 'Alpha', tool_call: true, limit: { context: 100, output: 10 } },
      'bravo': { name: 'Bravo', tool_call: true, limit: { context: 100, output: 10 } },
    } }) },
    limits: { fetchLimits: async () => ({
      limits: {
        alpha: { go: 50, 'go-plus': 1 },
        bravo: { go: 10, 'go-plus': 99 },
      },
      traits: {},
    }) },
    store: new MemoryCatalogStore(),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    sortMode: () => 'quota-desc',
    limitPlan: () => plan,
  })
  try {
    // Go 档：alpha 50 > bravo 10。
    const first = await runtime.refresh()
    assert.deepEqual(first!.models.map(model => model.id), ['alpha', 'bravo'])
    // Plus 档：bravo 99 > alpha 1，顺序反转，证明排序读的是当前档位。
    plan = 'go-plus'
    const second = await runtime.refresh()
    assert.deepEqual(second!.models.map(model => model.id), ['bravo', 'alpha'])
  } finally {
    await runtime.dispose()
  }
})

test('排序读取器抛错时回退到名称正序，目录照常发布', async () => {
  const { OpenCodeGoLiveRuntime, resolveConfig, MemoryCatalogStore } = await import('../src/index.js')
  const runtime = new OpenCodeGoLiveRuntime({
    config: resolveConfig({ apiKeyEnv: 'K', catalog: { refreshOnStart: false, refreshIntervalMs: 0 } }),
    source: { fetchProvider: async () => ({ models: {
      'zulu': { name: 'Zulu', tool_call: true, limit: { context: 100, output: 10 } },
      'alpha': { name: 'Alpha', tool_call: true, limit: { context: 100, output: 10 } },
    } }) },
    store: new MemoryCatalogStore(),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    sortMode: () => { throw new Error('config unavailable') },
  })
  try {
    const snapshot = await runtime.refresh()
    assert.ok(snapshot !== undefined, '排序读取失败不应阻止目录发布')
    assert.deepEqual(snapshot!.models.map(model => model.id), ['alpha', 'zulu'])
  } finally {
    await runtime.dispose()
  }
})

