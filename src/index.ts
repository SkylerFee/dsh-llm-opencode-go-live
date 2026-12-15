import type {} from '@deepseek-ai/dsh-settings'
import type { Context } from '@deepseek-ai/cordis'
import * as Llm from '@deepseek-ai/dsh-llm'
import { LlmError, resolveImageAttachmentAccess } from '@deepseek-ai/dsh-llm'
import * as Credentials from '@deepseek-ai/dsh-credentials'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { setTimeout as delay } from 'node:timers/promises'
import { Config, resolveConfig } from './config.js'
import type { ResolvedConfig } from './config.js'
import { createUsageSource } from './balance.js'
import type { UsageEnvelope, UsageSource } from './balance.js'
import { diffCatalogs } from './diff.js'
import { createLimitsSource, LIMIT_PLANS } from './limits.js'
import type { LimitPlan, LimitsSnapshot, LimitsSource } from './limits.js'
import { modelBadge } from './badge.js'
import { createDynamicAdapter, ROUTE_ID } from './provider.js'
import { DEFAULT_SORT_MODE, resolveSortMode, sortModels } from './sort.js'
import type { SortMode } from './sort.js'
import { createModelsSource } from './source.js'
import type { ModelsSource } from './source.js'
import { JsonCatalogStore, MemoryCatalogStore } from './store.js'
import type { CatalogSnapshot, CatalogStore } from './store.js'
import { transformProvider } from './transform.js'

export { Config, resolveConfig } from './config.js'
export type { CatalogConfig, ResolvedConfig } from './config.js'
export { createUsageSource, OPENCODE_GO_USAGE_URL, parseUsageResponse } from './balance.js'
export type { UsageEnvelope, UsageErrorCode, UsageReport, UsageSource, UsageWindow } from './balance.js'
export { diffCatalogs } from './diff.js'
export type { CatalogDiff } from './diff.js'
export { createLimitsSource, LIMIT_PLANS, OPENCODE_GO_LIMITS_URL, parseLimits } from './limits.js'
export { DEFAULT_SORT_MODE, isSortMode, resolveSortMode, SORT_MODES, sortModels } from './sort.js'
export type { SortMode } from './sort.js'
export { OTHER_VENDOR, vendorCounts, vendorLabel, vendorOf } from './vendor.js'
export type { LimitsSource, LimitsSnapshot, LimitPlan, LimitTable, ModelLimit, ModelTraits, TraitTable } from './limits.js'
export { OPEN_CODE_GO_POLICIES, policyFor } from './policy.js'
export type { OpenCodeGoApi, OpenCodeGoPolicy } from './policy.js'
export { createModelsSource } from './source.js'
export type { ModelsSource, ModelsSourceOptions, SourceModel, SourceProvider } from './source.js'
export { JsonCatalogStore, MemoryCatalogStore } from './store.js'
export type { CatalogSnapshot, CatalogStore } from './store.js'
export { transformProvider } from './transform.js'
export type { CatalogDiagnostic, TransformResult } from './transform.js'
export { createDynamicAdapter, createDynamicProvider, DISPLAY_NAME, ROUTE_ID } from './provider.js'
export type { MediaResolution } from './provider.js'

export const name = 'llm-opencode-go-live'
export const inject = ['llm', 'credentials']
const STARTUP_RETRY_MS = 15_000
const MAX_STARTUP_RETRIES = 4

/** 浏览器可访问的余额路由；client.js 以平行常量引用同一路径。 */
export const BALANCE_ROUTE_PATH = '/api/opencode-go-live/balance'
/** 浏览器可访问的主动刷新路由；client.js 以平行常量引用同一路径。 */
export const REFRESH_ROUTE_PATH = '/api/opencode-go-live/refresh'
/** 浏览器可访问的套餐额度路由；client.js 以平行常量引用同一路径。 */
export const LIMITS_ROUTE_PATH = '/api/opencode-go-live/limits'
const USAGE_TIMEOUT_MS = 10_000

/**
 * 宿主 Fetch 路由注册面。
 * 与 `@deepseek-ai/dsh-client-connection` 的 host 契约一致；按服务发现使用，
 * 使发布包不必新增该依赖（与既有 `ctx.get('fs')` 的反射式窄接口同一姿态）。
 */
interface HostFetchRoute {
  path: string
  methods: readonly string[]
  requestBody: 'buffered' | 'streaming'
  fetch: (request: Request) => Promise<Response>
}

interface HostConnectionFace {
  fetch: { register(route: HostFetchRoute): () => void }
}

/** 携带可选浏览器载体的上下文视图；`connection` 未挂载时为 undefined。 */
interface ContextWithConnection extends Context {
  connection?: HostConnectionFace
}

interface RuntimeOptions {
  config: ResolvedConfig
  source: ModelsSource
  /** 额度来源；省略或解析失败时快照不带额度，界面少一列而模型照常可用。 */
  limits?: LimitsSource
  store: CatalogStore
  logger: Pick<Context['logger'], 'info' | 'warn' | 'error'>
  onCatalogUpdated?: () => void
  /**
   * 读取当前排序方式。配置是 volatile 的，因此每次刷新都重新取，
   * 而不是构造时快照一次；省略时用 `config.sort`。
   */
  sortMode?: () => SortMode
  /**
   * 读取当前展示档位。按额度排序以这一档为准，因此它同样每次刷新重新取；
   * 省略时用 `config.limitPlan`。
   */
  limitPlan?: () => LimitPlan
}

/** 目录运行时，负责快照恢复和原子刷新。 */
export class OpenCodeGoLiveRuntime {
  private snapshot: CatalogSnapshot | undefined
  private refreshPromise: Promise<CatalogSnapshot | undefined> | undefined
  private startupPromise: Promise<void> | undefined
  private refreshTimer: NodeJS.Timeout | undefined
  /** 连续失败次数；一次成功即归零，用于计算退避等待。 */
  private consecutiveFailures = 0
  private activeRefresh: AbortController | undefined
  private readonly lifetime = new AbortController()
  private disposed = false

  public constructor(private readonly options: RuntimeOptions) {}

  /** 恢复快照并按配置执行启动刷新。 */
  start(): Promise<void> {
    this.startupPromise ??= this.startOnce()
    return this.startupPromise
  }

  private async startOnce(): Promise<void> {
    const snapshot = await this.options.store.load()
    if (this.disposed) return
    this.snapshot = snapshot
    if (snapshot !== undefined) this.options.onCatalogUpdated?.()
    if (this.options.config.catalog.refreshOnStart) {
      for (let attempt = 0; attempt <= MAX_STARTUP_RETRIES && !this.disposed; attempt += 1) {
        if (await this.refresh() !== undefined) break
        if (attempt < MAX_STARTUP_RETRIES && !this.disposed) {
          try {
            await delay(STARTUP_RETRY_MS, undefined, { signal: this.lifetime.signal })
          } catch (error) {
            if (!this.disposed) throw error
          }
        }
      }
    }
    if (this.disposed) return
    this.scheduleNext()
  }

  /**
   * 安排下一次刷新。
   *
   * 成功时按 `refreshIntervalMs` 匀速轮询；失败时按 `refreshRetryMinMs` 起步、
   * 每次翻倍递增到 `refreshRetryMaxMs` 封顶。这样一次瞬时故障（上游 5xx、
   * 网络抖动）不必等到下一个完整间隔——默认 10 分钟——才重试，而持续故障也不会
   * 变成对上游的高频轮询。
   *
   * 不用 `setInterval` 是因为间隔要随结果变化；`unref` 保证不拖住宿主退出。
   */
  private scheduleNext(): void {
    if (this.refreshTimer !== undefined) {
      clearTimeout(this.refreshTimer)
      this.refreshTimer = undefined
    }
    const interval = this.options.config.catalog.refreshIntervalMs
    if (this.disposed || interval === 0) return
    const wait = this.consecutiveFailures === 0 ? interval : this.retryDelayMs()
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined
      void this.refresh()
    }, wait)
    this.refreshTimer.unref?.()
  }

  /**
   * 每次刷新结束后重新排程。
   *
   * 排程必须挂在「任何一次刷新完成」而不是「定时器回调完成」上：启动刷新、
   * 定时刷新和卡片上的主动刷新都可能失败，只有统一在 `refresh()` 之后重排，
   * 退避才会对所有这些入口生效（否则主动刷新失败后仍会傻等常规间隔）。
   */
  private rescheduleIfIdle(): void {
    if (this.disposed) return
    this.scheduleNext()
  }

  /**
   * 读取当前排序方式；读取器抛错或给出非法值时回退到默认排序。
   *
   * 排序配置是纯展示偏好，读它失败不该让整次目录刷新失败——那会连带丢掉模型。
   * @returns 当前生效的排序方式。
   */
  private readSortMode(): SortMode {
    try {
      return resolveSortMode(this.options.sortMode?.() ?? this.options.config.sort)
    } catch {
      return DEFAULT_SORT_MODE
    }
  }

  /**
   * 读取当前展示档位；非法值回退到默认档。
   *
   * 按额度排序以这一档为准，因此与排序方式同一条降级路径。
   * @returns 当前生效的档位。
   */
  private readLimitPlan(): LimitPlan {
    const fallback = this.options.config.limitPlan
    try {
      const value = this.options.limitPlan?.() ?? fallback
      return typeof value === 'string' && (LIMIT_PLANS as readonly string[]).includes(value)
        ? value as LimitPlan
        : fallback
    } catch {
      return fallback
    }
  }

  /**
   * 抓取套餐额度；任何失败都只记警告并返回 undefined。
   *
   * 额度是纯展示增强，不能影响模型目录：端点改版、字段消失或网络故障时，
   * 刷新照常发布模型，只是界面上少一列。这也保证了「模型可用」不依赖一个
   * 未文档化的第三方端点。
   * @param signal - 与目录抓取共享的超时信号。
   * @returns 模型 id 到额度的映射；失败或未配置来源时为 undefined。
   */
  private async fetchLimitsSafely(signal: AbortSignal): Promise<LimitsSnapshot | undefined> {
    if (this.options.limits === undefined) return undefined
    try {
      const snapshot = await this.options.limits.fetchLimits(signal)
      // 额度与属性都为空时按"没有展示数据"处理，快照不带这两个字段。
      return Object.keys(snapshot.limits).length === 0 && Object.keys(snapshot.traits).length === 0
        ? undefined
        : snapshot
    } catch (error) {
      if (!this.disposed) {
        this.options.logger.warn(
          `llm-opencode-go-live: plan limits unavailable; models stay usable without them (${String(error)})`,
        )
      }
      return undefined
    }
  }

  /**
   * 计算下一次失败重试的等待时间：从 `refreshRetryMinMs` 起按失败次数翻倍。
   *
   * 使用位运算之前先夹住指数，避免失败次数很大时 `2 ** n` 溢出成 Infinity
   * 后与上限取最小值的结果失去意义。
   * @returns 夹在 `[refreshRetryMinMs, refreshRetryMaxMs]` 内的等待毫秒数。
   */
  private retryDelayMs(): number {
    const { refreshRetryMinMs, refreshRetryMaxMs } = this.options.config.catalog
    if (refreshRetryMinMs <= 0 || refreshRetryMaxMs <= 0) return Math.max(0, refreshRetryMaxMs)
    const exponent = Math.min(this.consecutiveFailures - 1, 30)
    return Math.min(refreshRetryMinMs * 2 ** exponent, refreshRetryMaxMs)
  }

  /** 获取当前目录快照。 */
  getSnapshot(): CatalogSnapshot | undefined {
    return this.snapshot
  }

  /**
   * 刷新来源并在完整转换成功后发布。
   *
   * 无论成功还是失败，结束时都会按最新结果重排下一次定时刷新：成功回到常规间隔，
   * 失败按退避提前重试。这样启动刷新、定时刷新和卡片上的主动刷新共享同一套节奏。
   * @returns 成功快照；失败时保留旧快照并返回 undefined。
   */
  async refresh(): Promise<CatalogSnapshot | undefined> {
    if (this.disposed) return undefined
    if (this.refreshPromise !== undefined) return this.refreshPromise
    this.refreshPromise = this.refreshOnce().finally(() => {
      this.refreshPromise = undefined
      this.rescheduleIfIdle()
    })
    return this.refreshPromise
  }

  /** 中止并等待刷新任务结束；路由注册由 Cordis 入口持有。 */
  async dispose(): Promise<void> {
    this.disposed = true
    this.lifetime.abort()
    this.activeRefresh?.abort()
    if (this.refreshTimer !== undefined) {
      clearTimeout(this.refreshTimer)
      this.refreshTimer = undefined
    }
    await this.startupPromise?.catch(() => undefined)
    await this.refreshPromise
  }

  private async refreshOnce(): Promise<CatalogSnapshot | undefined> {
    const timeout = this.options.config.catalog.refreshTimeoutMs
    const controller = new AbortController()
    this.activeRefresh = controller
    const timer = timeout === 0 ? undefined : setTimeout(() => controller.abort(), timeout)
    try {
      const source = await this.options.source.fetchProvider(controller.signal)
      if (this.disposed) return undefined
      const display = await this.fetchLimitsSafely(controller.signal)
      if (this.disposed) return undefined
      const result = transformProvider(source)
      if (result.models.length === 0 && result.diagnostics.some(item => item.code !== 'DEPRECATED_MODEL')) {
        throw new Error('llm-opencode-go-live: source produced no valid models')
      }
      // 排序放在这里而不是 transform 里：按额度排序需要额度表，而额度与本轮目录
      // 是分别抓取的，只有此处同时握有两者。快照顺序即所有界面看到的顺序。
      const models = sortModels(
        result.models,
        display?.limits,
        this.readSortMode(),
        this.readLimitPlan(),
      )
      const snapshot: CatalogSnapshot = {
        version: 1,
        checkedAt: new Date().toISOString(),
        models,
        diagnostics: result.diagnostics,
        ...(display === undefined || Object.keys(display.limits).length === 0 ? {} : { limits: display.limits }),
        ...(display === undefined || Object.keys(display.traits).length === 0 ? {} : { traits: display.traits }),
        ...(Object.keys(result.vendors).length === 0 ? {} : { vendors: result.vendors }),
      }
      await this.options.store.save(snapshot)
      if (this.disposed) return undefined
      this.snapshot = snapshot
      this.consecutiveFailures = 0
      this.options.onCatalogUpdated?.()
      this.options.logger.info(`llm-opencode-go-live: refreshed ${result.models.length} models`)
      return snapshot
    } catch (error) {
      if (!this.disposed) {
        // 连续失败计数驱动退避：下一次重试会比常规间隔更快，但每次翻倍直到上限。
        this.consecutiveFailures += 1
        this.options.logger.warn(
          `llm-opencode-go-live: refresh failed (${this.consecutiveFailures} in a row); ` +
          `keeping the last successful snapshot, next attempt in ${this.retryDelayMs()}ms (${String(error)})`,
        )
      }
      return undefined
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      this.activeRefresh = undefined
    }
  }

}

/** 一次 API Key 判定的最终结论；`value` 是可直接放进请求头的密钥。 */
export type ApiKeyVerdict =
  | { ok: true; value: string }
  | { ok: false; code: 'MISSING_CREDENTIAL' | 'INVALID_CREDENTIAL'; message: string }

/**
 * 用宿主提供的校验器判定一个已解析出的 API Key。
 *
 * 宿主的校验能力在 0.2.3-alpha.1 迁移过一次：此前是 `@deepseek-ai/dsh-llm` 的
 * `assertUsableApiKey(raw, pkg, ref)`（直接抛错），此后更名为 `@deepseek-ai/dsh-credentials`
 * 的 `normalizeApiKey(raw)`（返回判定结果）。两条都存在过的版本没有，因此按能力探测
 * 而不是按版本号分支；两条都缺失时不让插件带着无法校验的密钥继续跑。
 *
 * 抽成纯函数是为了可测：插件自身的 devDependency 只能钉住一条版本线，真实宿主
 * 可能跑在另一条上，分支必须能被独立覆盖。
 * @param value - 从凭据服务解析出的原始密钥。
 * @param ref - 该密钥对应的引用名，仅用于诊断文案。
 * @param host - 本次运行时可用的校验能力；缺省时读取实际导入的宿主模块。
 * @returns 判定结果，不抛错。
 */
export function judgeApiKey(
  value: string,
  ref: string,
  host: { normalizeApiKey?: unknown; assertUsableApiKey?: unknown } = {
    normalizeApiKey: (Credentials as { normalizeApiKey?: unknown }).normalizeApiKey,
    assertUsableApiKey: (Llm as { assertUsableApiKey?: unknown }).assertUsableApiKey,
  },
): ApiKeyVerdict {
  const normalizeApiKey = host.normalizeApiKey as
    | ((raw: string) => { ok: true; value: string } | { ok: false; reason: 'empty' | 'illegalCharacters' })
    | undefined
  if (typeof normalizeApiKey === 'function') {
    const checked = normalizeApiKey(value)
    if (checked.ok) return { ok: true, value: checked.value }
    return {
      ok: false,
      code: 'INVALID_CREDENTIAL',
      message: checked.reason === 'empty'
        ? `llm-opencode-go-live: the API key resolved from ${ref} is blank; set ${ref} to the raw key (the web Models page writes it) or export it in the launching environment`
        : `llm-opencode-go-live: the API key resolved from ${ref} contains characters no HTTP header can carry; set ${ref} to the raw key alone (the web Models page writes it)`,
    }
  }
  const assertUsableApiKey = host.assertUsableApiKey as
    | ((raw: string, pkg: string, ref: string) => string)
    | undefined
  if (typeof assertUsableApiKey === 'function') {
    try {
      return { ok: true, value: assertUsableApiKey(value, 'llm-opencode-go-live', ref) }
    } catch (error) {
      // 旧宿主自行抛出 LlmError，这里只把它的文案转成判定结果，保留同一码值语义。
      return {
        ok: false,
        code: 'INVALID_CREDENTIAL',
        message: error instanceof Error ? error.message : 'llm-opencode-go-live: the resolved API key is unusable',
      }
    }
  }
  // 两条路径都不存在：宿主这套版本既没有旧校验也没有新校验，属于不认识的宿主。
  return {
    ok: false,
    code: 'MISSING_CREDENTIAL',
    message: 'llm-opencode-go-live: host provides no API key validator (neither dsh-llm assertUsableApiKey nor dsh-credentials normalizeApiKey)',
  }
}

/**
 * 解析当前路由的 API Key。
 * 模型适配器与余额路由共用同一条凭据路径，避免两处对引用名与校验的理解分叉。
 * @param ctx - Cordis 上下文。
 * @param apiKeyEnv - 凭据引用名。
 * @returns 可用的 API Key。
 */
async function resolveLiveApiKey(ctx: Context, apiKeyEnv: string): Promise<string> {
  const ref = credentialRef(apiKeyEnv)
  const credentials = ctx.get('credentials')
  if (credentials === undefined) {
    throw new LlmError('llm-opencode-go-live: credentials service is not mounted', 'MISSING_CREDENTIAL')
  }
  const value = (await credentials.resolve(ref))?.value
  if (value === undefined) {
    throw new LlmError(`llm-opencode-go-live: missing credential ${ref}`, 'MISSING_CREDENTIAL')
  }
  const verdict = judgeApiKey(value, ref)
  if (verdict.ok) return verdict.value
  throw new LlmError(verdict.message, verdict.code)
}

/**
 * 余额路由处理器：解析 API Key、查询上游用量并返回统一响应包。
 * 认证由 `/api` 桥在到达本处理器之前完成；本处理器始终返回 HTTP 200，
 * 客户端按 envelope 的 code 渲染本地化文案。
 * @param ctx - Cordis 上下文。
 * @param apiKeyEnv - 读取当前凭据引用的函数；与模型适配器一样按请求取值，volatile 变更立即生效。
 * @param source - 用量来源；测试与代理可覆盖端点。
 * @param request - 浏览器请求；其 signal 与超时共同约束上游访问。
 * @returns JSON 响应，不包含密钥或上游响应原文。
 */
async function balanceRoute(
  ctx: Context,
  apiKeyEnv: () => string,
  source: UsageSource,
  request: Request,
): Promise<Response> {
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(USAGE_TIMEOUT_MS)])
  let envelope: UsageEnvelope
  try {
    const apiKey = await resolveLiveApiKey(ctx, apiKeyEnv())
    envelope = await source.fetchUsage(apiKey, signal)
  } catch (error) {
    if (error instanceof LlmError) {
      // 凭据存在但不可用（空白/含非法字符）与「根本取不到凭据」都归入
      // MISSING_CREDENTIAL：客户端对这两者的处置一致——提示用户去设置密钥。
      envelope = { ok: false, code: 'MISSING_CREDENTIAL', message: error.message }
    } else {
      envelope = { ok: false, code: 'UNKNOWN', message: 'llm-opencode-go-live: balance route failed' }
      ctx.logger.warn(`llm-opencode-go-live: balance route failed (${String(error)})`)
    }
  }
  return new Response(JSON.stringify(envelope), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  })
}

/**
 * 主动刷新路由处理器：把目录刷新交给运行时，并回报相对上一份目录的变化。
 *
 * 与定时刷新和启动刷新共用同一个 `refresh()`，因此并发点击不会叠加请求；刷新失败时
 * 运行时保留旧目录，这里只回报失败，由界面提示用户重试。认证由 `/api` 桥在到达本
 * 处理器之前完成，与余额路由相同；响应始终 HTTP 200，客户端按 envelope 渲染。
 * 导出以便测试直接注入替身运行时（避免测试访问真实 Models.dev）。
 * @param runtime - 目录运行时。
 * @returns JSON 响应：成功时给出新增/移除/更新的模型 id 与模型总数。
 */
export async function refreshRoute(runtime: OpenCodeGoLiveRuntime): Promise<Response> {
  const before = runtime.getSnapshot()
  const snapshot = await runtime.refresh()
  if (snapshot === undefined) {
    return new Response(JSON.stringify({
      ok: false,
      code: 'REFRESH_FAILED',
      message: 'llm-opencode-go-live: catalog refresh failed; the previous catalog is kept',
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  const diff = diffCatalogs(before, snapshot)
  return new Response(JSON.stringify({
    ok: true,
    checkedAt: snapshot.checkedAt,
    total: snapshot.models.length,
    added: diff.added,
    removed: diff.removed,
    updated: diff.updated,
  }), { status: 200, headers: { 'content-type': 'application/json' } })
}

/**
 * 套餐额度路由处理器。
 *
 * 额度是快照里的附带信息，因此这里只读当前快照、不触发任何网络访问：模型目录
 * 刷新时顺带更新额度，界面按需读取。认证由 `/api` 桥在到达本处理器之前完成，
 * 与余额路由一致。
 * @param runtime - 目录运行时。
 * @returns JSON 响应：`{ ok: true, checkedAt, plans, limits }`。
 */
async function limitsRoute(runtime: OpenCodeGoLiveRuntime): Promise<Response> {
  const snapshot = runtime.getSnapshot()
  return new Response(JSON.stringify({
    ok: true,
    checkedAt: snapshot?.checkedAt ?? null,
    // 档位顺序由服务端确定，避免客户端各自排序导致三档错位。
    plans: [...LIMIT_PLANS],
    limits: snapshot?.limits ?? {},
    // 数据属性与额度同源，一并下发，客户端不需要为标识多请求一次。
    traits: snapshot?.traits ?? {},
    // 厂商同属展示数据，合并进同一个只读响应，避免再多一次往返。
    vendors: snapshot?.vendors ?? {},
  }), { status: 200, headers: { 'content-type': 'application/json' } })
}

/**
 * 读取当前排序方式。
 *
 * 配置是 volatile 引用：Settings 写入后引用会被就地更新，因此每次刷新重新 `get()`
 * 才能拿到新值；读不到或值非法时回退到默认排序，避免一次配置异常把目录弄乱。
 * @param config - Cordis 配置对象。
 * @returns 当前生效的排序方式。
 */
function readSortMode(config: Config): SortMode {
  try {
    return resolveSortMode(config.sort?.get())
  } catch {
    return DEFAULT_SORT_MODE
  }
}

/**
 * 读取当前展示档位。
 *
 * 与排序同一姿态：按额度排序以这一档为准，读到非法值时回退到默认档。
 * @param config - Cordis 配置对象。
 * @returns 当前生效的档位。
 */
function readLimitPlan(config: Config): LimitPlan {
  const value = config.limitPlan?.get()
  return typeof value === 'string' && (LIMIT_PLANS as readonly string[]).includes(value)
    ? value as LimitPlan
    : 'go'
}

/**
 * Cordis 插件入口。插件直接注册 Harness 原生 LLM 适配器。
 * @param ctx - Cordis 上下文。
 * @param config - 插件配置。
 */
export function apply(
  ctx: Context,
  config: Config,
): void {
  ctx.inject(['settings'], (child) => { child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)) })
  const resolvedConfig = resolveConfig({
    apiKeyEnv: config.apiKeyEnv.get(),
    catalog: config.catalog,
    showBalanceOverlay: config.showBalanceOverlay?.get(),
    limitPlan: config.limitPlan?.get(),
    sort: config.sort?.get(),
  })
  const usageSource = createUsageSource()
  const runtime = new OpenCodeGoLiveRuntime({
    config: resolvedConfig,
    // 排序与档位都是 volatile 配置：每次刷新重新读取，改档位不必等下一次目录刷新。
    sortMode: () => readSortMode(config),
    limitPlan: () => readLimitPlan(config),
    source: createModelsSource(),
    limits: createLimitsSource(),
    store: resolvedConfig.catalog.cachePath === undefined
      ? new MemoryCatalogStore()
      : new JsonCatalogStore(resolvedConfig.catalog.cachePath),
    logger: ctx.logger,
    onCatalogUpdated: () => registration.replace([ROUTE_ID]),
  })
  const registration = ctx.llm.registerAdapter(
    [ROUTE_ID],
    createDynamicAdapter(
      () => runtime.getSnapshot(),
      () => resolveLiveApiKey(ctx, config.apiKeyEnv.get()),
      {
        // 宿主附件服务与文件系统映射按请求解析，与内置适配器的接线一致；
        // 挂载缺失时请求中的图片被明确拒绝，而不是静默丢弃。
        resolveAttachments: () => ctx.get('attachments'),
        resolveImageAccess: (attachments, ref) => resolveImageAttachmentAccess(
          attachments,
          hostPath => (ctx.get('fs') as { processPathFromHostPath(hostPath: string): string | undefined } | undefined)
            ?.processPathFromHostPath(hostPath),
          ref,
        ),
      },
      // 官方角标：会话页模型选择器由宿主原生渲染。额度按当前档位实时读取，
      // 切换档位触发 settings/document-updated → 宿主刷新目录 → 重新读角标；
      // 区域受限模型用 warning 角标优先提示合规信息。整个函数不抛错。
      model => {
        const snapshot = runtime.getSnapshot()
        return modelBadge(
          snapshot?.limits?.[model.id],
          snapshot?.traits?.[model.id],
          readLimitPlan(config),
        )
      },
    ),
  )
  // 余额路由与主动刷新路由都是可选能力：纯 CLI composition 不挂载 connection，此时不注册也不报错。
  ctx.inject(['connection'], (child) => {
    const connection = (child as ContextWithConnection).connection
    if (connection === undefined) return
    child.effect(() => connection.fetch.register({
      path: BALANCE_ROUTE_PATH,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: request => balanceRoute(child, () => config.apiKeyEnv.get(), usageSource, request),
    }))
    child.effect(() => connection.fetch.register({
      path: REFRESH_ROUTE_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: () => refreshRoute(runtime),
    }))
    child.effect(() => connection.fetch.register({
      path: LIMITS_ROUTE_PATH,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: () => limitsRoute(runtime),
    }))
  })
  void runtime.start().catch(error => {
    ctx.logger.error(`llm-opencode-go-live: startup failed (${String(error)})`)
  })
  ctx.effect(() => () => runtime.dispose())
}
