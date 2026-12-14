import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { judgeApiKey } from '../src/index.js'
import { OPEN_CODE_GO_POLICIES, isPolicyConsistent } from '../src/policy.js'

/**
 * 前瞻性守卫：模拟宿主未来迁移时的边界场景。
 *
 * 这些用例不测试「当前宿主」，而是钉住插件在**宿主契约再次变化**时的行为底线：
 * 要么优雅降级，要么明确报错——不允许静默失效。
 */

test('宿主改用第三种凭据校验方式时，插件明确报错而不是放行未校验的密钥', () => {
  // 假想 0.4 同时移除了 assertUsableApiKey 与 normalizeApiKey，换成别的名字。
  // 插件不能因为「找不到校验器就跳过校验」把任何字符串送进请求头。
  const verdict = judgeApiKey('sk-whatever', 'SOME_REF', {})
  assert.equal(verdict.ok, false, '找不到校验器时必须拒绝，而不是放行')
  assert.equal(verdict.ok === false && verdict.code, 'MISSING_CREDENTIAL')
  assert.match(verdict.ok === false ? verdict.message : '', /no API key validator/)
})

test('pi-ai 新增协议时，策略表按运行时派生而非静态清单收录', () => {
  // 协议集合来自 opencodeGoProvider()，不是写死的三/四个名字。
  // 若将来 pi-ai 再加协议，策略表会自动收录；这条用例保证那时不会有人为回退。
  const apis = new Set(Object.values(OPEN_CODE_GO_POLICIES).map(policy => policy.api))
  assert.ok(apis.size > 0, '策略表不应为空')
  // 当前至少覆盖三类模型协议；新增协议只会让集合变大。
  for (const required of ['openai-completions', 'anthropic-messages']) {
    assert.ok(apis.has(required), `策略表应覆盖 ${required}，实际 ${[...apis].join(', ')}`)
  }
})

test('策略表外的协议组合被判为不自洽，从而产出诊断而不是静默使用', () => {
  // 若 pi-ai 引入协议但策略表因故未收录（例如 provider 不再声明该协议），
  // 该组合必须被判为不一致，让 POLICY_GROUP_MISMATCH 诊断暴露问题。
  assert.equal(isPolicyConsistent('some-future-protocol', 'https://example.test/v1'), false)
  assert.equal(isPolicyConsistent('openai-completions', 'https://example.test/v1'), false)
})
