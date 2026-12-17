import { isAbsolute } from 'node:path'
import type { Volatile } from '@deepseek-ai/cordis'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import type { CredentialRef } from '@deepseek-ai/dsh-credentials'
import z from '@deepseek-ai/schemastery'
import { LIMIT_PLANS } from './limits.js'
import type { LimitPlan } from './limits.js'
import { DEFAULT_SORT_MODE, isSortMode, SORT_MODES } from './sort.js'
import type { SortMode } from './sort.js'

/** 会话页模型选择器默认展示的额度档位。 */
const DEFAULT_LIMIT_PLAN: LimitPlan = 'go'

/** OpenCode Go 动态目录插件的配置。 */
export interface Config {
  /** Harness 凭据引用，不是 API Key 本身。 */
  apiKeyEnv: Volatile<string>
  /** 目录刷新策略。 */
  catalog?: CatalogConfig
  /**
   * 是否在 Web 客户端渲染余额悬浮面板。
   * 仅客户端消费：Host 运行时不读取该值，只把它作为 volatile 字段暴露给供应商卡片编辑。
   */
  showBalanceOverlay?: Volatile<boolean>
  /**
   * 会话页模型选择器展示哪一档套餐额度。
   * 客户端卡片负责读写，Host 的目录运行时也读取它来计算官方 badge 的额度；
   * 单选，默认 Go。
   */
  limitPlan?: Volatile<LimitPlan>
  /**
   * 模型列表的排序方式：名称或额度，正序或倒序。
   * 仅客户端与目录运行时消费，不改变模型成员资格。
   */
  sort?: Volatile<SortMode>
}

/**
 * 暴露凭据引用供供应商页面编辑，目录参数仍由插件配置管理。
 * 默认引用名取自 live 路由，避免与 Models 页为内置 `opencode-go` 派生的 `OPENCODE_GO_API_KEY` 撞名。
 * `showBalanceOverlay` 保持顶层 volatile 字段：嵌套对象的 volatile 投影未经验证，顶层与 `apiKeyEnv` 同构。
 */
export const Config = z.object({
  apiKeyEnv: z.string().role('credential-ref').default('OPENCODE_GO_LIVE_API_KEY').volatile(),
  catalog: z.object({
    cachePath: z.string(),
    refreshOnStart: z.boolean(),
    refreshIntervalMs: z.number().step(1).min(0).max(Number.MAX_SAFE_INTEGER),
    refreshTimeoutMs: z.number().step(1).min(0).max(Number.MAX_SAFE_INTEGER),
    refreshRetryMaxMs: z.number().step(1).min(0).max(Number.MAX_SAFE_INTEGER),
    refreshRetryMinMs: z.number().step(1).min(0).max(Number.MAX_SAFE_INTEGER),
  }),
  showBalanceOverlay: z.boolean().default(true).volatile(),
  // 单选：会话页模型选择器同时只显示一档，避免 trigger 被三档文本挤爆。
  limitPlan: z.union(LIMIT_PLANS).default(DEFAULT_LIMIT_PLAN).volatile(),
  // 合成单一字段：卡片只有一个下拉框，一次写入同时决定依据与方向。
  sort: z.union(SORT_MODES).default(DEFAULT_SORT_MODE).volatile(),
})

/** 目录刷新配置。 */
export interface CatalogConfig {
  /**
   * 可选的绝对路径；启用跨重启目录恢复。
   * bundle 的 `cordis.patch.yml` 默认将其设为 Harness home 下的 `cache/opencode-go-live.json`
   * （默认即 `~/.dsh/cache/opencode-go-live.json`，设置 `$DSH_HOME` 时位于其下）；未设置时目录只保存在内存。
   */
  cachePath?: string
  /** 启动后是否允许网络刷新。默认值为 true。 */
  refreshOnStart?: boolean
  /** 连续刷新间隔；零表示仅启动和显式刷新。 */
  refreshIntervalMs?: number
  /**
   * 整次目录刷新的超时预算；目录抓取与套餐额度/数据属性抓取共享这一份预算。
   * 预算耗尽时整次刷新失败并保留上一份完整快照。零表示不设超时。
   */
  refreshTimeoutMs?: number
  /**
   * 刷新失败后首次重试的等待时间；成功一次后回到 `refreshIntervalMs`。
   * 零表示失败后只等常规间隔，不做快速重试。
   */
  refreshRetryMinMs?: number
  /**
   * 失败重试的等待上限；每次失败按倍递增直到触顶。
   * 默认等于常规间隔，因此不会比"等下一轮"更慢。
   */
  refreshRetryMaxMs?: number
}

/** 已解析的不可变配置。 */
export interface ResolvedConfig {
  apiKeyEnv: CredentialRef
  catalog: {
    cachePath?: string
    refreshOnStart: boolean
    refreshIntervalMs: number
    refreshTimeoutMs: number
    refreshRetryMinMs: number
    refreshRetryMaxMs: number
  }
  /** 余额悬浮面板的展示意图；客户端读取，Host 不消费。 */
  showBalanceOverlay: boolean
  /** 会话页模型选择器展示的额度档位；客户端读取，Host 不消费。 */
  limitPlan: LimitPlan
  /** 模型列表排序方式；目录运行时与客户端共用。 */
  sort: SortMode
}

const DEFAULTS: ResolvedConfig['catalog'] = {
  refreshOnStart: true,
  refreshIntervalMs: 600_000,
  refreshTimeoutMs: 30_000,
  refreshRetryMinMs: 60_000,
  refreshRetryMaxMs: 600_000,
}

const DEFAULT_SHOW_BALANCE_OVERLAY = true

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 判断输入是否为已知额度档位。
 * @param value - 待校验值。
 * @returns 属于 `LIMIT_PLANS` 闭集时为 true。
 */
function isLimitPlan(value: unknown): value is LimitPlan {
  return typeof value === 'string' && (LIMIT_PLANS as readonly string[]).includes(value)
}

function nonNegativeSafeInteger(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`llm-opencode-go-live: ${field} must be a non-negative safe integer`)
  }
  return value
}

/**
 * 校验并解析插件配置。
 * @param input - Cordis 配置输入。
 * @returns 可供运行时使用的配置快照。
 */
export function resolveConfig(input: unknown): ResolvedConfig {
  if (!isRecord(input) || typeof input.apiKeyEnv !== 'string' || input.apiKeyEnv.length === 0) {
    throw new TypeError('llm-opencode-go-live: apiKeyEnv is required')
  }
  const apiKeyEnv = credentialRef(input.apiKeyEnv)
  const catalog = isRecord(input.catalog) ? input.catalog : {}
  if (catalog.cachePath !== undefined && (typeof catalog.cachePath !== 'string' || !isAbsolute(catalog.cachePath))) {
    throw new TypeError('llm-opencode-go-live: catalog.cachePath must be an absolute path')
  }
  const refreshOnStart = catalog.refreshOnStart === undefined ? DEFAULTS.refreshOnStart : catalog.refreshOnStart
  if (typeof refreshOnStart !== 'boolean') {
    throw new TypeError('llm-opencode-go-live: catalog.refreshOnStart must be boolean')
  }
  const refreshIntervalMs = catalog.refreshIntervalMs === undefined
    ? DEFAULTS.refreshIntervalMs
    : nonNegativeSafeInteger(catalog.refreshIntervalMs, 'catalog.refreshIntervalMs')
  // 默认上限等于常规间隔：失败后的快速重试绝不会比"等下一轮"更慢。
  const refreshRetryMaxMs = catalog.refreshRetryMaxMs === undefined
    ? (refreshIntervalMs > 0 ? refreshIntervalMs : DEFAULTS.refreshRetryMaxMs)
    : nonNegativeSafeInteger(catalog.refreshRetryMaxMs, 'catalog.refreshRetryMaxMs')
  const requestedRetryMinMs = catalog.refreshRetryMinMs === undefined
    ? DEFAULTS.refreshRetryMinMs
    : nonNegativeSafeInteger(catalog.refreshRetryMinMs, 'catalog.refreshRetryMinMs')
  // 退避区间必须收窄：首次重试晚于上限时，倍增至上限会让"快速重试"比直接等一轮还慢。
  const refreshRetryMinMs = Math.min(requestedRetryMinMs, refreshRetryMaxMs)
  const showBalanceOverlay = input.showBalanceOverlay === undefined
    ? DEFAULT_SHOW_BALANCE_OVERLAY
    : input.showBalanceOverlay
  if (typeof showBalanceOverlay !== 'boolean') {
    throw new TypeError('llm-opencode-go-live: showBalanceOverlay must be boolean')
  }
  const limitPlan = input.limitPlan === undefined ? DEFAULT_LIMIT_PLAN : input.limitPlan
  // 档位是闭集：写错档位名会让整个配置不可用，因此在这里明确拒绝而不是静默回退到默认档。
  if (!isLimitPlan(limitPlan)) {
    throw new TypeError(`llm-opencode-go-live: limitPlan must be one of ${LIMIT_PLANS.join(', ')}`)
  }
  const sort = input.sort === undefined ? DEFAULT_SORT_MODE : input.sort
  // 与档位同一姿态：排序方式也是闭集，写错时明确拒绝。
  if (!isSortMode(sort)) {
    throw new TypeError(`llm-opencode-go-live: sort must be one of ${SORT_MODES.join(', ')}`)
  }
  const resolved: ResolvedConfig = {
    apiKeyEnv,
    catalog: {
      ...(catalog.cachePath === undefined ? {} : { cachePath: catalog.cachePath }),
      refreshOnStart,
      refreshIntervalMs,
      refreshTimeoutMs: catalog.refreshTimeoutMs === undefined
        ? DEFAULTS.refreshTimeoutMs
        : nonNegativeSafeInteger(catalog.refreshTimeoutMs, 'catalog.refreshTimeoutMs'),
      refreshRetryMinMs,
      refreshRetryMaxMs,
    },
    showBalanceOverlay,
    limitPlan,
    sort,
  }
  return Object.freeze({
    apiKeyEnv: resolved.apiKeyEnv,
    catalog: Object.freeze(resolved.catalog),
    showBalanceOverlay,
    limitPlan,
    sort,
  })
}
