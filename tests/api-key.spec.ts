import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { judgeApiKey } from '../src/index.js'

/**
 * 凭据校验的两条宿主路径。
 *
 * 宿主在 0.2.3-alpha.1 把校验从 `dsh-llm.assertUsableApiKey` 迁到了
 * `dsh-credentials.normalizeApiKey`。插件必须同时支持两侧，而自身的
 * devDependency 只能钉住一条版本线，所以这里显式注入两种能力组合来覆盖分支。
 */

/** 新宿主的能力替身：行为对齐 dsh-credentials 的 normalizeApiKey。 */
const modernHost = {
  normalizeApiKey: (raw: string) =>
    raw.trim().length === 0
      ? { ok: false as const, reason: 'empty' as const }
      : /^[\x21-\x7E]+$/.test(raw.trim())
        ? { ok: true as const, value: raw.trim() }
        : { ok: false as const, reason: 'illegalCharacters' as const },
}

/** 旧宿主的能力替身：行为对齐 dsh-llm 的 assertUsableApiKey（合法返回、非法抛错）。 */
const legacyHost = {
  assertUsableApiKey: (raw: string, pkg: string, ref: string) => {
    const value = raw.trim()
    if (value.length === 0) throw new Error(`${pkg}: the API key resolved from ${ref} is blank`)
    if (!/^[\x21-\x7E]+$/.test(value)) throw new Error(`${pkg}: the API key resolved from ${ref} contains illegal characters`)
    return value
  },
}

test('新宿主：normalizeApiKey 合法时返回 trim 后的密钥', () => {
  const verdict = judgeApiKey('  sk-test-secret  ', 'OPENCODE_GO_LIVE_API_KEY', modernHost)
  assert.deepEqual(verdict, { ok: true, value: 'sk-test-secret' })
})

test('新宿主：空白密钥报 INVALID_CREDENTIAL 且不回显密钥', () => {
  const verdict = judgeApiKey('   ', 'OPENCODE_GO_LIVE_API_KEY', modernHost)
  assert.equal(verdict.ok, false)
  assert.equal(verdict.ok === false && verdict.code, 'INVALID_CREDENTIAL')
  assert.match(verdict.ok === false ? verdict.message : '', /is blank/)
})

test('新宿主：含换行的密钥报 INVALID_CREDENTIAL', () => {
  const verdict = judgeApiKey('invalid\nkey', 'OPENCODE_GO_LIVE_API_KEY', modernHost)
  assert.equal(verdict.ok, false)
  assert.equal(verdict.ok === false && verdict.code, 'INVALID_CREDENTIAL')
  // 诊断文案不得把密钥本身带出去。
  assert.ok(!(verdict.ok === false ? verdict.message : '').includes('invalid\nkey'))
})

test('旧宿主：assertUsableApiKey 存在时走旧路径并同样 trim', () => {
  const verdict = judgeApiKey('  sk-legacy-key  ', 'OPENCODE_GO_LIVE_API_KEY', legacyHost)
  assert.deepEqual(verdict, { ok: true, value: 'sk-legacy-key' })
})

test('旧宿主：抛出的 LlmError 被转成 INVALID_CREDENTIAL 判定而不是逃逸', () => {
  const verdict = judgeApiKey('   ', 'OPENCODE_GO_LIVE_API_KEY', legacyHost)
  assert.equal(verdict.ok, false)
  assert.equal(verdict.ok === false && verdict.code, 'INVALID_CREDENTIAL')
})

test('新旧能力并存时优先用 normalizeApiKey（返回判定而非抛错）', () => {
  const verdict = judgeApiKey('ok-key', 'REF', {
    normalizeApiKey: () => ({ ok: true as const, value: 'from-normalize' }),
    assertUsableApiKey: () => 'from-assert',
  })
  assert.deepEqual(verdict, { ok: true, value: 'from-normalize' })
})

test('两条校验能力都缺失时给出可诊断的 MISSING_CREDENTIAL', () => {
  const verdict = judgeApiKey('sk-key', 'OPENCODE_GO_LIVE_API_KEY', {})
  assert.equal(verdict.ok, false)
  assert.equal(verdict.ok === false && verdict.code, 'MISSING_CREDENTIAL')
  assert.match(verdict.ok === false ? verdict.message : '', /no API key validator/)
})
