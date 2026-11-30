/**
 * 模型列表排序策略。
 *
 * 排序发生在目录快照产出的边界上，而不是各个界面：会话页模型选择器、Models 卡片
 * 列表与 `/model` 弹窗都直接使用快照里的模型顺序，在这里排一次即可全部生效。
 * 排序只作用于本路由自己的模型，其他供应商走各自的适配器，顺序不受影响。
 */
import type { Api, Model } from '@earendil-works/pi-ai'
import type { LimitPlan, LimitTable } from './limits.js'

/**
 * 可选的排序方式：名称或额度，各自支持正序与倒序。
 *
 * 合成单一字段而不是拆成「依据 + 方向」两个，是因为卡片只有一个下拉框，
 * 一次写入就能同时改变两者，也不需要处理两个字段的非法组合。
 */
export const SORT_MODES = ['name-asc', 'name-desc', 'quota-asc', 'quota-desc'] as const

/** 排序方式标识。 */
export type SortMode = (typeof SORT_MODES)[number]

/** 未配置时的排序方式：按名称正序，与既有行为一致。 */
export const DEFAULT_SORT_MODE: SortMode = 'name-asc'

/**
 * 判断输入是否为已知排序方式。
 * @param value - 待校验值。
 * @returns 属于 `SORT_MODES` 闭集时为 true。
 */
export function isSortMode(value: unknown): value is SortMode {
  return typeof value === 'string' && (SORT_MODES as readonly string[]).includes(value)
}

/**
 * 把配置输入归一化为排序方式。
 *
 * 与`limitPlan`同一姿态：非法值明确拒绝而不是静默回退，避免「配置写错但界面
 * 看起来能用」这种最难排查的状态。
 * @param value - 配置里的原始值；`undefined` 表示未配置。
 * @returns 生效的排序方式。
 * @throws {TypeError} 取值不在闭集内时抛出。
 */
export function resolveSortMode(value: unknown): SortMode {
  if (value === undefined) return DEFAULT_SORT_MODE
  if (!isSortMode(value)) {
    throw new TypeError(`llm-opencode-go-live: sort must be one of ${SORT_MODES.join(', ')}`)
  }
  return value
}

/** 按显示名比较：忽略大小写，同名回退到 id 保证结果稳定。 */
function compareName(left: Model<Api>, right: Model<Api>): number {
  return left.name.localeCompare(right.name, 'en', { sensitivity: 'base' })
    || left.id.localeCompare(right.id, 'en', { sensitivity: 'base' })
}

/**
 * 取某一档额度用于排序。
 *
 * `null` 是上游对「该档不计量」的表达（免费模型），界面显示 ∞，因此按正无穷
 * 参与排序——它确实是最高额度；字段缺失才是真正的未知，返回 undefined。
 * @param limits - 模型 id 到各档额度的映射。
 * @param plan - 当前展示的档位。
 * @param modelId - 模型 id。
 * @returns 用于比较的数值；该档未知时为 undefined。
 */
function quotaRank(limits: LimitTable | undefined, plan: LimitPlan, modelId: string): number | undefined {
  const value = limits?.[modelId]?.[plan]
  if (value === null) return Number.POSITIVE_INFINITY
  return typeof value === 'number' ? value : undefined
}

/**
 * 按指定方式排列模型。
 *
 * 额度排序以**当前展示档位**的额度为准：`limitPlan` 换了，按额度排序的结果也会跟着变，
 * 否则「按额度排序」看到的数字与排序依据不是同一列。
 *
 * 降级规则：该档额度未知的模型**始终排在最后**（无论正序倒序），因为它们没有可比较
 * 的数值，混在中间会让顺序看起来毫无规律。所有并列都用名称正序兜底，保证同一输入
 * 每次得到同一顺序。
 * @param models - 本次通过校验的模型。
 * @param limits - 目录快照里的额度表；缺失时额度排序退化为名称排序。
 * @param mode - 排序方式。
 * @param plan - 当前展示的档位，决定按哪一列额度排序。
 * @returns 排序后的新数组；入参保持不变。
 */
export function sortModels(
  models: readonly Model<Api>[],
  limits: LimitTable | undefined,
  mode: SortMode,
  plan: LimitPlan,
): Model<Api>[] {
  const sorted = [...models].sort((left, right) => compareName(left, right))
  if (mode === 'name-asc') return sorted
  if (mode === 'name-desc') return sorted.reverse()
  const descending = mode === 'quota-desc'
  return sorted.sort((left, right) => {
    const a = quotaRank(limits, plan, left.id)
    const b = quotaRank(limits, plan, right.id)
    // 未知额度不参与比较：两个都未知时保持名称顺序，一个未知时它排到最后。
    if (a === undefined && b === undefined) return compareName(left, right)
    if (a === undefined) return 1
    if (b === undefined) return -1
    // 额度相等时仍用名称兜底，避免 sort 的不稳定性让顺序在多次刷新间漂移。
    return (descending ? b - a : a - b) || compareName(left, right)
  })
}
