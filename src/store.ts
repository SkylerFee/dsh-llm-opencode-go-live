import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import type { Api, Model } from '@earendil-works/pi-ai'
import type { LimitTable, TraitTable } from './limits.js'
import { policyFor } from './policy.js'
import type { CatalogDiagnostic } from './transform.js'

/** 可恢复的目录快照；不包含凭据、请求或响应内容。 */
export interface CatalogSnapshot {
  version: 1
  checkedAt: string
  models: readonly Model<Api>[]
  diagnostics: readonly CatalogDiagnostic[]
  /**
   * 模型 id 到套餐额度的映射。
   *
   * 与模型列表属于同一份快照、同一轮刷新（抓取失败时整份快照保留不更新）。
   * 字段本身保持可选，只为兼容升级前保存的旧快照；存在时必与 `models`
   * 同一轮写入，因此不参与 `isSnapshot` 的强校验。
   */
  limits?: LimitTable
  /**
   * 模型 id 到数据属性的映射：是否用于训练、是否零数据保留、是否有区域限制。
   *
   * 与 `limits` 同源同轮，缺失只可能是升级前的旧快照；不参与强校验。
   */
  traits?: TraitTable
  /**
   * 模型 id 到厂商标识的映射，仅供界面分组。
   *
   * 与 `limits` 同样是纯展示信息：缺失时界面把模型归入「其他」，
   * 不影响模型可用性，因此不参与强校验。
   */
  vendors?: Readonly<Record<string, string | undefined>>
}

/** 目录快照存储抽象。 */
export interface CatalogStore {
  load(): Promise<CatalogSnapshot | undefined>
  save(snapshot: CatalogSnapshot): Promise<void>
}

/** 测试和嵌入式运行时使用的内存存储。 */
export class MemoryCatalogStore implements CatalogStore {
  private snapshot: CatalogSnapshot | undefined

  /** 读取当前快照。 */
  load(): Promise<CatalogSnapshot | undefined> {
    return Promise.resolve(this.snapshot)
  }

  /** 替换当前快照。 */
  save(snapshot: CatalogSnapshot): Promise<void> {
    this.snapshot = snapshot
    return Promise.resolve()
  }
}

/** 使用临时文件加 rename 保存的本地目录存储。 */
export class JsonCatalogStore implements CatalogStore {
  public constructor(private readonly path: string) {}

  /** 读取并校验快照；损坏文件按不存在处理。 */
  async load(): Promise<CatalogSnapshot | undefined> {
    try {
      const value: unknown = JSON.parse(await readFile(this.path, 'utf8'))
      if (!isSnapshot(value)) return undefined
      return {
        version: 1,
        checkedAt: value.checkedAt,
        diagnostics: value.diagnostics,
        ...(value.limits === undefined ? {} : { limits: value.limits }),
        ...(value.traits === undefined ? {} : { traits: value.traits }),
        ...(value.vendors === undefined ? {} : { vendors: value.vendors }),
        models: value.models.map(model => {
          const policy = policyFor(model.id)
          return {
            id: model.id,
            name: model.name,
            api: policy.api,
            provider: 'opencode-go-live',
            baseUrl: policy.baseUrl,
            reasoning: model.reasoning,
            ...(policy.thinkingLevelMap === undefined ? {} : { thinkingLevelMap: policy.thinkingLevelMap }),
            ...(policy.compat === undefined ? {} : { compat: policy.compat }),
            input: model.input,
            cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
            contextWindow: model.contextWindow,
            maxTokens: model.maxTokens,
          }
        }),
      }
    } catch {
      return undefined
    }
  }

  /** 原子替换快照文件。 */
  async save(snapshot: CatalogSnapshot): Promise<void> {
    await mkdir(dirname(this.path), { recursive: true })
    const temporary = `${this.path}.${process.pid}.tmp`
    await writeFile(temporary, `${JSON.stringify(snapshot)}\n`, { mode: 0o600 })
    await rename(temporary, this.path)
  }
}

function isSnapshot(value: unknown): value is CatalogSnapshot {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<CatalogSnapshot>
  return candidate.version === 1
    && typeof candidate.checkedAt === 'string'
    && Array.isArray(candidate.models)
    && candidate.models.every(isModel)
    && Array.isArray(candidate.diagnostics)
}

function isModel(value: unknown): value is Model<Api> {
  if (typeof value !== 'object' || value === null) return false
  const model = value as Partial<Model<Api>>
  return typeof model.id === 'string'
    && model.id.length > 0
    && typeof model.name === 'string'
    && model.provider === 'opencode-go-live'
    && model.api === policyFor(model.id).api
    && model.baseUrl === policyFor(model.id).baseUrl
    && typeof model.reasoning === 'boolean'
    && Array.isArray(model.input)
    && model.input.length > 0
    && model.input.every(input => input === 'text' || input === 'image')
    && model.input.includes('text')
    && typeof model.contextWindow === 'number'
    && Number.isSafeInteger(model.contextWindow)
    && model.contextWindow > 0
    && typeof model.maxTokens === 'number'
    && Number.isSafeInteger(model.maxTokens)
    && model.maxTokens > 0
}
