import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { normalizeContext } from '@earendil-works/pi-ai'
import type { Api, Model, TranscriptContext } from '@earendil-works/pi-ai'
import { estimateContextTokens } from '@earendil-works/pi-ai/utils/estimate'
import { createDynamicProvider } from '../src/provider.js'

/** 夹具模型的上游端点；不会真实触达。 */
const BASE_URL = 'https://example.test/v1'

/**
 * 构造一个用于夹紧测试的 pi-ai 模型。
 * @param contextWindow - 模型声明的上下文窗口。
 * @param maxTokens - 模型声明的输出上限。
 * @param api - 请求协议；默认使用本次线上故障的 OpenAI Completions。
 * @returns 可直接传给动态 Provider 的模型。
 */
function probeModel(
  contextWindow: number,
  maxTokens: number,
  api: Api = 'openai-completions',
): Model<Api> {
  return {
    id: 'probe-model',
    name: 'Probe',
    api,
    provider: 'opencode-go-live',
    baseUrl: BASE_URL,
    reasoning: api === 'anthropic-messages',
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    contextWindow,
    maxTokens,
    ...(api === 'openai-completions'
      ? { compat: { supportsStore: false, supportsStrictMode: true, maxTokensField: 'max_tokens' as const } }
      : {}),
  }
}

/**
 * 构造一个只有单条长用户消息的请求上下文。
 * @param textLength - 用户消息正文长度，用来把 pi-ai 的字符估算推过窗口。
 * @returns pi-ai 归一化后的请求上下文。
 */
function probeContext(textLength: number): TranscriptContext {
  return normalizeContext({
    systemPrompt: 'fixture system prompt',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'x'.repeat(textLength) }], timestamp: 0 }],
  })
}

/**
 * 发起一次流式请求并捕获上游请求体中的输出上限。
 * @param provider - 被测动态 Provider。
 * @param model - 请求模型。
 * @param context - 请求上下文。
 * @param options - 额外的流选项；省略时使用模型默认输出上限。
 * @returns 上游请求体中的 max_tokens / max_output_tokens 字段。
 */
async function captureRequestMaxTokens(
  provider: ReturnType<typeof createDynamicProvider>,
  model: Model<Api>,
  context: TranscriptContext,
  options: { reasoning?: 'high'; maxTokens?: number } = {},
): Promise<unknown> {
  let maxTokens: unknown
  const fetch: typeof globalThis.fetch = async (_input, init) => {
    const raw = init?.body
    const body = typeof raw === 'string' ? JSON.parse(raw) as Record<string, unknown> : undefined
    maxTokens = body?.max_tokens ?? body?.max_output_tokens
    return new Response('{"error":{"message":"fixture refusal"}}', {
      status: 400,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    for await (const _event of provider.streamSimple(model, context, {
      apiKey: 'test-key',
      maxRetries: 0,
      fetch,
      ...options,
    })) { /* 夹具以 400 结束；只检查请求体。 */ }
  } catch {
    // pi-ai 透传上游错误；断言输出上限即可。
  }
  return maxTokens
}

test('上下文充足时不改写模型与输出上限，也不写兜底日志', async () => {
  const model = probeModel(1_000_000, 384_000)
  const warnings: string[] = []
  const provider = createDynamicProvider([model], { warn: message => { warnings.push(message) } })
  const maxTokens = await captureRequestMaxTokens(provider, model, probeContext(350))
  assert.equal(maxTokens, 384_000)
  assert.deepEqual(warnings, [])
  assert.equal(model.contextWindow, 1_000_000)
})

test('调用方声明的小输出上限在正常上下文下保持原样', async () => {
  const model = probeModel(1_000_000, 512)
  const provider = createDynamicProvider([model])
  const maxTokens = await captureRequestMaxTokens(provider, model, probeContext(350))
  assert.equal(maxTokens, 512)
})

test('估算上下文超出窗口时恢复可用输出上限，且不修改注册的模型元数据', async () => {
  const model = probeModel(8_000, 4_096)
  const warnings: string[] = []
  const provider = createDynamicProvider([model], { warn: message => { warnings.push(message) } })
  const context = probeContext(40_000)
  // 先确认夹具确实落入了 pi-ai 会夹到 1 的区间（按当前 pi-ai 的估算公式）。
  assert.ok(estimateContextTokens(context).tokens > 8_000)
  const maxTokens = await captureRequestMaxTokens(provider, model, context)
  // 原上限 4096 低于单次恢复上限 32768，因此恢复为调用方允许的 4096，而不是 1。
  assert.equal(maxTokens, 4_096)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0] ?? '', /pi-ai clamped max_tokens for probe-model from 4096 to/)
  assert.equal(model.contextWindow, 8_000)
  assert.equal(model.maxTokens, 4_096)
})

test('显式传入的调用方上限在夹紧时被保留为恢复目标', async () => {
  const model = probeModel(8_000, 64_000)
  const warnings: string[] = []
  const provider = createDynamicProvider([model], { warn: message => { warnings.push(message) } })
  const maxTokens = await captureRequestMaxTokens(provider, model, probeContext(40_000), { maxTokens: 6_144 })
  assert.equal(maxTokens, 6_144)
  assert.equal(warnings.length, 1)
})

test('夹紧到中等输出上限（高于 1024 但低于目标）时仍按异常恢复', async () => {
  const model = probeModel(20_000, 65_536)
  const warnings: string[] = []
  const provider = createDynamicProvider([model], { warn: message => { warnings.push(message) } })
  const context = normalizeContext({
    systemPrompt: 'fixture system prompt',
    messages: [
      { role: 'system', content: 's'.repeat(350), timestamp: 0 },
      { role: 'user', content: [{ type: 'text', text: 'x'.repeat(38_000) }], timestamp: 0 },
    ],
  })
  const maxTokens = await captureRequestMaxTokens(provider, model, context)
  assert.equal(maxTokens, 32_768)
  assert.equal(warnings.length, 1)
})

test('Anthropic Messages 协议被夹紧时同样恢复输出上限', async () => {
  const model = probeModel(8_000, 4_096, 'anthropic-messages')
  const provider = createDynamicProvider([model])
  const maxTokens = await captureRequestMaxTokens(provider, model, probeContext(40_000), { reasoning: 'high' })
  assert.equal(maxTokens, 4_096)
  assert.equal(model.contextWindow, 8_000)
})
