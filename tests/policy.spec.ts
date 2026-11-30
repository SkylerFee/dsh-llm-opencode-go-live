import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { opencodeGoProvider } from '@earendil-works/pi-ai/providers/opencode-go'
import { apiOf, isPolicyConsistent, OPEN_CODE_GO_POLICIES, policyFor } from '../src/policy.js'

/**
 * 钉住 pi-ai 策略表里某个真实模型的 id 与端点，避免用虚构 id 断言「已知模型」。
 * @returns 一个已知模型及其策略。
 */
function knownModel(): { id: string; policy: (typeof OPEN_CODE_GO_POLICIES)[string] } {
  const [id, policy] = Object.entries(OPEN_CODE_GO_POLICIES)[0] ?? []
  assert.ok(id !== undefined && policy !== undefined, 'pi-ai 策略表不应为空')
  return { id, policy }
}

test('已知模型从 pi-ai 表取得策略，未知模型回退到通用 Completions', () => {
  const { id, policy } = knownModel()
  assert.equal(policyFor(id), OPEN_CODE_GO_POLICIES[id])
  // 未知 id 用完默认策略：OpenCode Go 的通用端点，且不假设工具调用能力。
  const fallback = policyFor('a-model-pi-ai-has-never-seen')
  assert.equal(fallback.api, 'openai-completions')
  assert.equal(fallback.baseUrl, 'https://opencode.ai/zen/go/v1')
  assert.equal(fallback.supportsTools, false)
  // 默认策略是共享常量：调用方不能靠改它污染其他模型的策略。
  assert.equal(policyFor('another-unknown'), fallback)
})

test('策略表覆盖 pi-ai 提供的每个模型，且端点非空', () => {
  // 策略表由 pi-ai 内置模型表派生，条目数必须与来源一致，否则会有模型静默落到默认策略。
  const models = opencodeGoProvider().getModels()
  assert.ok(models.length > 0, 'pi-ai 应提供至少一个 OpenCode Go 模型')
  for (const model of models) {
    const policy = OPEN_CODE_GO_POLICIES[model.id]
    assert.ok(policy !== undefined, `缺少策略：${model.id}`)
    assert.ok(policy.baseUrl.length > 0, `端点为空：${model.id}`)
  }
})

test('apiOf 原样返回策略协议', () => {
  const { policy } = knownModel()
  assert.equal(apiOf(policy), policy.api)
})

test('通用 Completions 与默认端点始终视为自洽', () => {
  // 这是默认降级目标：来源里的新模型本来就没有已知策略，不能因为表里没有就报不一致。
  assert.equal(isPolicyConsistent('openai-completions', 'https://opencode.ai/zen/go/v1'), true)
})

test('已知协议的端点必须与策略表一致，不一致时报不自洽', () => {
  const { policy } = knownModel()
  // 与表中该协议声明的端点一致 → 自洽。
  assert.equal(isPolicyConsistent(policy.api, policy.baseUrl), true)
  // 同一协议换一个端点 → 不自洽，transform 会据此产出 POLICY_GROUP_MISMATCH。
  assert.equal(isPolicyConsistent(policy.api, `${policy.baseUrl}/moved`), false)
})

test('策略表里没有的协议组合一律不自洽', () => {
  // 构造一个表里不存在的组合：默认端点配非 Completions 协议。
  assert.equal(isPolicyConsistent('anthropic-messages', 'https://example.test/no-such-endpoint'), false)
})
