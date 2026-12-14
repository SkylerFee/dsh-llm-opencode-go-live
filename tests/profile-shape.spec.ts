import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { ResolvedPiAiProviderProfile } from '@deepseek-ai/dsh-llm-pi-ai'
import { createDynamicAdapter, IMAGE_BUDGET, ROUTE_ID } from '../src/provider.js'
import type { CatalogSnapshot } from '../src/store.js'

/**
 * 宿主适配器 profile 的形状守卫。
 *
 * `ResolvedPiAiProviderProfile` 是 `dsh-llm-pi-ai` 的内部类型，插件手写了一个完整
 * 字面量来构造它。宿主每加一个必填字段，插件就得跟进一次，而漏掉时**不会报任何错**：
 * 0.3 新增 `maxRequestImages` / `imageOffloadCountQuantum` / `requestImageBudgetCount`
 * 三个必填项，缺失时 `Math.floor(maxRequestImageBytes / undefined / 4)` 得到 `NaN`，
 * 图片预算判定静默失效——不是崩溃，是错误的行为。
 *
 * 第一道防线是编译器（devDependency 与宿主同版时，缺字段直接 TS2741）；
 * 这条用例是第二道：从适配器的 `profiles()` 钩子取出真实运行的 profile，
 * 逐个断言必填字段是有限正整数，防止字段被写成 `undefined` 或 `NaN` 而类型上过关。
 */

/** 构造一个能取到真实 profile 的适配器；需要一个最小可用的目录快照。 */
function adapterProfile(): ResolvedPiAiProviderProfile {
  const models = [{
    id: 'probe-model',
    name: 'Probe',
    api: 'openai-completions' as const,
    provider: 'opencode-go-live',
    baseUrl: 'https://example.test/v1',
    reasoning: false,
    input: ['text' as const],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow: 8192,
    maxTokens: 1024,
  }]
  const snapshot: CatalogSnapshot = {
    version: 1,
    checkedAt: new Date(0).toISOString(),
    models,
    diagnostics: [],
  }
  const adapter = createDynamicAdapter(() => snapshot, async () => 'test-key')
  // profiles() 是适配器公开的钩子，返回宿主即将消费的同一对象。
  const profiles = (adapter as unknown as {
    config: { profiles: () => ReadonlyMap<string, ResolvedPiAiProviderProfile> }
  }).config.profiles()
  const profile = profiles.get(ROUTE_ID)
  assert.ok(profile !== undefined, `${ROUTE_ID} 的 profile 应当存在`)
  return profile
}

test('适配器 profile 的必填数值字段都是有限正整数，不会退化成 NaN', () => {
  const profile = adapterProfile()
  // 这些字段参与宿主的图片预算算术；任何一个为 undefined 都会让结果变成 NaN。
  const numeric: readonly (keyof ResolvedPiAiProviderProfile)[] = [
    'streamIdleTimeoutMs',
    'maxRequestImageBytes',
    'requestImagePixelBudget',
    'maxRequestImages',
    'imageOffloadCountQuantum',
    'requestImageBudgetCount',
  ]
  for (const field of numeric) {
    const value = profile[field]
    assert.equal(typeof value, 'number', `${String(field)} 必须是数字，实际 ${typeof value}`)
    assert.ok(Number.isFinite(value as number), `${String(field)} 必须是有限数，实际 ${String(value)}`)
    assert.ok((value as number) > 0, `${String(field)} 必须为正，实际 ${String(value)}`)
  }
})

test('图片预算可推导出有效的单图上限（复刻宿主的分配公式）', () => {
  const profile = adapterProfile()
  // 宿主 resolveImageRequestBudget 的分配公式：把聚合预算等分成 N 份，再按 base64
  // 的 4:3 膨胀率折算回原始字节。任一输入缺失都会让这里变成 NaN。
  const allocated = Math.floor(
    profile.maxRequestImageBytes / profile.requestImageBudgetCount / 4,
  ) * 3
  assert.ok(Number.isFinite(allocated), `分配字节数不应是 NaN，实际 ${allocated}`)
  assert.ok(allocated >= 1, `分配字节数必须至少能装下一张非空图片，实际 ${allocated}`)
  const perImage = Math.min(allocated, profile.maxImageBytes ?? allocated)
  assert.ok(Number.isFinite(perImage) && perImage >= 1, `单图上限无效：${perImage}`)
  // 卸载步长不能超过保留总数，否则一次溢出会清空整批。
  assert.ok(
    profile.imageOffloadCountQuantum <= (profile.maxRequestImages ?? 1),
    `卸载步长 ${profile.imageOffloadCountQuantum} 不应超过保留上限 ${profile.maxRequestImages}`,
  )
})

test('插件重述的图片预算常量与宿主默认值一致', () => {
  // 宿主没有通过包入口导出这些默认值（`dsh-llm-pi-ai` 只导出 Config/PiAiAdapter/apply
  // 等），所以插件只能在本模块重述。这条用例把重述值钉住，宿主调整默认值时
  // 升级 devDependency 后这里需要同步——升级过程会因此被看见，而不是悄悄漂移。
  assert.deepEqual(IMAGE_BUDGET, {
    maxRequestImages: 50,
    imageOffloadCountQuantum: 10,
    requestImageBudgetCount: 20,
    requestImagePixelBudget: 2048 * 2048,
    maxImageBytes: 1024 * 1024,
    maxRequestImageBytes: 20 * 1024 * 1024,
    streamIdleTimeoutMs: 300_000,
  })
})
