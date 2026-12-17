/**
 * OpenCode Go 套餐的按模型额度与数据属性。
 *
 * 数据源是官方页面自己在用的公开端点：
 * `GET https://opencode.ai/inference/go/v1/models`。
 * 每个模型带 `go.monthly_usage = { go, "go-plus", "go-teams" }`，单位是美元；
 * `null` 表示该模型不计量（免费模型）。
 *
 * 同一个 `go` 对象还带三个数据属性（官方 API 文档 `console/api/models` 有说明）：
 * - `training`：提供方是否用请求数据训练模型；
 * - `zdr`：是否零数据保留（Zero Data Retention）；
 * - `limited_regions`：是否有部分国家/地区被拒绝。
 *
 * 该端点无需鉴权、带 CORS `*`，但字段没有公开文档承诺，因此解析保持宽松：
 * 单个字段异常退化为"没有该数据"。不过抓取本身（网络、非 2xx、超时）失败时
 * 会让整次刷新失败，与模型目录一起保留上一份完整快照，不做半更新。
 */

/** 额度端点默认地址。 */
export const OPENCODE_GO_LIMITS_URL = 'https://opencode.ai/inference/go/v1/models'

/** 官方提供的三个订阅档位；顺序用于界面稳定展示。 */
export const LIMIT_PLANS = ['go', 'go-plus', 'go-teams'] as const

/** 订阅档位标识。 */
export type LimitPlan = (typeof LIMIT_PLANS)[number]

/** 单个模型的额度：某档为 null 表示不计量（免费），缺失表示该档未提供。 */
export type ModelLimit = Partial<Record<LimitPlan, number | null>>

/** 一次抓取的完整结果：模型 id → 额度。 */
export type LimitTable = Readonly<Record<string, ModelLimit>>

/**
 * 单个模型的数据属性。
 *
 * 三个字段都是可选的：上游只对 `go` 模型提供它们，且解析对缺失或类型不符
 * 一律忽略——缺失与 `false` 语义不同，界面必须能区分「明确没有限制」和
 * 「上游没说」。
 */
export interface ModelTraits {
  /** 提供方是否用该模型的请求数据训练模型。 */
  training?: boolean
  /** 是否零数据保留（不保留请求数据）。 */
  zdr?: boolean
  /** 是否有部分国家或地区被拒绝服务。 */
  limitedRegions?: boolean
}

/** 模型 id → 数据属性。 */
export type TraitTable = Readonly<Record<string, ModelTraits>>

/** 一次抓取同时得到的两份展示数据。 */
export interface LimitsSnapshot {
  /** 模型 id → 各档额度。 */
  limits: LimitTable
  /** 模型 id → 数据属性。 */
  traits: TraitTable
}

/** 额度来源的窄接口，便于测试与代理覆盖。 */
export interface LimitsSource {
  fetchLimits(signal: AbortSignal): Promise<LimitsSnapshot>
}

/** 额度来源的端点与 Fetch 覆盖。 */
export interface LimitsSourceOptions {
  baseUrl?: string
  fetch?: typeof globalThis.fetch
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 从 `go` 对象里取出三个布尔数据属性。
 *
 * 只采纳真正的布尔值：上游把字段写成 `null`、字符串或干脆省略时，都不记录，
 * 让界面保持「未知」而不是误报「没有限制」。
 * @param go - 响应里的 `go` 对象。
 * @returns 至少有一个属性时返回该对象，否则返回 undefined。
 */
function parseTraits(go: Record<string, unknown>): ModelTraits | undefined {
  const traits: ModelTraits = {}
  if (typeof go.training === 'boolean') traits.training = go.training
  if (typeof go.zdr === 'boolean') traits.zdr = go.zdr
  if (typeof go.limited_regions === 'boolean') traits.limitedRegions = go.limited_regions
  return Object.keys(traits).length === 0 ? undefined : traits
}

/**
 * 解析端点响应，同时产出额度与数据属性。
 *
 * `data` 里每项至少要有字符串 `id`；`go.monthly_usage` 里的每个档位只在是
 * 有限非负数或 `null` 时被采纳。未知档位、非数字、负数一律忽略而不是报错——
 * 上游新增字段或改类型时，插件应降级显示而不是整体失败。
 *
 * 额度与数据属性**独立收集**：一个模型可能只有额度没有属性，或反过来
 * （例如 `monthly_usage` 结构异常但 `limited_regions` 仍然可用）。
 * @param body - 已解析的 JSON 响应。
 * @returns 额度表与属性表；结构不符时两者都为空。
 */
export function parseLimits(body: unknown): LimitsSnapshot {
  const empty: LimitsSnapshot = { limits: {}, traits: {} }
  if (!isRecord(body) || !Array.isArray(body.data)) return empty
  const limits: Record<string, ModelLimit> = {}
  const traits: Record<string, ModelTraits> = {}
  for (const entry of body.data) {
    if (!isRecord(entry) || typeof entry.id !== 'string' || entry.id.length === 0) continue
    if (!isRecord(entry.go)) continue
    // 数据属性先收：它不依赖 monthly_usage 的结构，不该被额度的异常牵连。
    const parsedTraits = parseTraits(entry.go)
    if (parsedTraits !== undefined) traits[entry.id] = parsedTraits
    const usage = entry.go.monthly_usage
    // `monthly_usage: null` 是官方对"所有档位都不计量"的表达（免费模型），
    // 必须映射成三档全 ∞，而不是当作结构不符跳过——否则免费模型会显示横杠。
    if (usage === null) {
      limits[entry.id] = Object.fromEntries(LIMIT_PLANS.map(plan => [plan, null])) as ModelLimit
      continue
    }
    if (!isRecord(usage)) continue
    const limit: ModelLimit = {}
    let any = false
    for (const plan of LIMIT_PLANS) {
      const value = usage[plan]
      if (value === null) {
        limit[plan] = null
        any = true
      } else if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        limit[plan] = value
        any = true
      }
    }
    if (any) limits[entry.id] = limit
  }
  return { limits, traits }
}

/**
 * 创建额度来源适配器。
 * @param options - 端点和 Fetch 覆盖，用于代理与测试替身。
 * @returns 可注入刷新器的额度来源客户端。
 */
export function createLimitsSource(options: LimitsSourceOptions = {}): LimitsSource {
  const baseUrl = options.baseUrl ?? OPENCODE_GO_LIMITS_URL
  const fetcher = options.fetch ?? globalThis.fetch
  return {
    async fetchLimits(signal: AbortSignal): Promise<LimitsSnapshot> {
      const response = await fetcher(baseUrl, { signal, headers: { accept: 'application/json' } })
      if (!response.ok) {
        throw new Error(`llm-opencode-go-live: limits endpoint answered ${response.status}`)
      }
      return parseLimits(await response.json())
    },
  }
}

