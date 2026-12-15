import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'
import type { PiAiAdapterOptions, ResolvedPiAiProviderProfile } from '@deepseek-ai/dsh-llm-pi-ai'
import type { LlmModelBadge, LlmModelInfo } from '@deepseek-ai/dsh-llm'
import type { Api, CredentialStore, Model, Provider, StreamOptions } from '@earendil-works/pi-ai'
import { opencodeGoProvider } from '@earendil-works/pi-ai/providers/opencode-go'
import type { CatalogSnapshot } from './store.js'

/** 动态路由固定身份。 */
export const ROUTE_ID = 'opencode-go-live'
export const DISPLAY_NAME = 'OpenCode Go (Live)'
/**
 * pi-ai 请求层接受的模型类型。
 *
 * 不在这里枚举协议：`Api` 在 pi-ai 里是开放字符串，协议集合随版本演进
 * （1.9.0 起新增 `google-generative-ai`）。写死协议联合会让新增协议的模型
 * 在类型层被挡下，而运行时 pi-ai 本来就能发。
 */

/** 直接注册到 Harness `ctx.llm` 的适配器所需的密钥解析器。 */
export type ApiKeyResolver = () => Promise<string>

/**
 * 将 Harness 会话标识传给 OpenCode Go 的所有请求协议。
 * @param options - pi-ai 请求参数。
 * @returns 保留原参数并附加会话请求头的参数。
 */
function withSessionHeader<T extends StreamOptions>(options: T | undefined): T | undefined {
  if (options?.sessionId === undefined) return options
  return { ...options, headers: { ...options.headers, 'x-opencode-session': options.sessionId } }
}

/**
 * 复用 pi-ai 内置 OpenCode Go 的请求实现，只替换路由身份和动态模型快照。
 * @param models - 已完成来源校验的动态模型。
 * @returns 使用内置 mixed-API 传输实现的动态 Provider。
 */
export function createDynamicProvider(models: readonly Model<Api>[]): Provider {
  // pi-ai 1.1.0 把 opencodeGoProvider() 的返回类型收窄到它当时声明的三种协议，
  // 但 pi-ai 的 Api 是开放字符串，新版本会引入新协议（1.9.0 的 google-generative-ai）。
  // 这里按 Provider<Api> 使用：协议合法性由 policy.ts 的 SUPPORTED_APIS 在运行时
  // 依当前 pi-ai 派生判定，而不是在类型层写死一份会过期的清单。
  const base = opencodeGoProvider() as unknown as Provider<Api>
  const requestModel = (model: Model<Api>): Model<Api> => ({
    ...model,
    // 保留 live 路由给 Harness 解析；pi-ai 请求层需要 OpenCode Go 身份来启用兼容处理。
    provider: 'opencode-go',
  })
  return {
    id: ROUTE_ID,
    name: DISPLAY_NAME,
    ...(base.baseUrl === undefined ? {} : { baseUrl: base.baseUrl }),
    ...(base.headers === undefined ? {} : { headers: base.headers }),
    auth: base.auth,
    getModels: () => models,
    stream: (model, context, options) => base.stream(requestModel(model), context, withSessionHeader(options) as never),
    streamSimple: (model, context, options) => base.streamSimple(requestModel(model), context, withSessionHeader(options)),
  }
}

const EMPTY_CREDENTIALS: CredentialStore = {
  read: async () => undefined,
  list: async () => [],
  modify: async (_provider, mutate) => mutate(undefined),
  delete: async () => undefined,
}

const DEFAULT_RETRY_POLICY: ResolvedPiAiProviderProfile['retryPolicy'] = Object.freeze({
  mode: 'normal',
  maxRetries: 5,
  retryableCodes: Object.freeze(['EMPTY_RESPONSE', 'RATE_LIMIT', 'SERVER', 'TIMEOUT', 'TRANSPORT']),
  initialDelayMs: 500,
  maxDelayMs: 10_000,
  jitterRatio: 0.1,
})

/**
 * 图片请求预算。
 *
 * `ResolvedPiAiProviderProfile` 是宿主适配器的**内部**类型：插件手写一个完整字面量
 * 就意味着宿主每加一个必填字段都要人肉跟进一次。0.3 新增了 `maxRequestImages`、
 * `imageOffloadCountQuantum`、`requestImageBudgetCount` 三个必填项，缺失时宿主不会
 * 报错——`Math.floor(maxRequestImageBytes / undefined / 4)` 会算出 `NaN`，图片预算
 * 判定静默失效。因此这里显式写全，并由 `tests/profile-shape.spec.ts` 守住。
 *
 * 取值沿用宿主内置适配器的默认值（`dsh-llm-pi-ai` 的 `config.ts`）；宿主没有通过
 * 包入口导出这些常量，所以只能在本模块重述，并由测试比对。
 */
export const IMAGE_BUDGET = Object.freeze({
  /** 一次请求最多保留多少张图片；超出后卸载最旧的若干张。 */
  maxRequestImages: 50,
  /** 一次数量溢出卸载多少张，避免每来一张就重写一次请求前缀。 */
  imageOffloadCountQuantum: 10,
  /** 聚合字节预算的等分数，用于推导单图硬上限。 */
  requestImageBudgetCount: 20,
  /** 总像素预算；保留完整的 2048px 归一化附件。 */
  requestImagePixelBudget: 2048 * 2048,
  /** 单图硬上限的兜底值（base64 编码前）。 */
  maxImageBytes: 1024 * 1024,
  /** 单张图片请求级 base64 载荷上限。 */
  maxRequestImageBytes: 20 * 1024 * 1024,
  /** Provider 空闲超时：超过该时长没有数据就判定连接僵死。 */
  streamIdleTimeoutMs: 300_000,
})

function profileFor(models: readonly Model<Api>[]): ResolvedPiAiProviderProfile {
  return {
    provider: ROUTE_ID,
    displayName: DISPLAY_NAME,
    streamIdleTimeoutMs: IMAGE_BUDGET.streamIdleTimeoutMs,
    maxRequestImageBytes: IMAGE_BUDGET.maxRequestImageBytes,
    requestImagePixelBudget: IMAGE_BUDGET.requestImagePixelBudget,
    maxRequestImages: IMAGE_BUDGET.maxRequestImages,
    imageOffloadCountQuantum: IMAGE_BUDGET.imageOffloadCountQuantum,
    requestImageBudgetCount: IMAGE_BUDGET.requestImageBudgetCount,
    maxImageBytes: IMAGE_BUDGET.maxImageBytes,
    retryPolicy: DEFAULT_RETRY_POLICY,
    piProvider: createDynamicProvider(models),
    modelErrors: new Map(),
    configuredMaxTokens: new Map(),
  }
}

/**
 * 宿主媒体解析依赖：durable 附件存储与图片执行世界路径桥接。
 * 两个钩子来自宿主 `attachments`/`fs` 服务；缺失时请求中的图片引用会被拒绝，
 * 文件块不受影响（请求组装层已把文件投影为句柄文本）。
 */
export type MediaResolution = Pick<PiAiAdapterOptions, 'resolveAttachments' | 'resolveImageAccess'>

/**
 * 为模型列表附加官方角标的解析函数。
 *
 * 入参是宿主已经产出的模型元数据，返回该模型的 `badge`。
 * 返回 `undefined` 表示不显示角标；函数不得抛出——展示增强出错不该让模型目录消失。
 */
export type ModelBadgeResolver = (model: LlmModelInfo) => LlmModelBadge | undefined

/**
 * 带官方模型角标的 pi-ai 适配器。
 *
 * 宿主 `PiAiAdapter.listModels` 只返回 `provider/id/name/inputModalities`，
 * 不带角标；这里在它的结果上逐模型附加 `badge`，由宿主目录与原生
 * `ModelSelect` 渲染。凭据缺失时宿主先返回空列表，因此这里也得到空列表。
 */
class DynamicBadgeAdapter extends PiAiAdapter {
  private readonly badge: ModelBadgeResolver

  /**
   * @param options - 透传给宿主 `PiAiAdapter` 的构造参数。
   * @param badge - 按模型元数据给出角标的解析函数。
   */
  constructor(options: PiAiAdapterOptions, badge: ModelBadgeResolver) {
    super(options)
    this.badge = badge
  }

  /**
   * 列出模型并附加官方角标。
   *
   * 角标按当前模型计算，因此切换档位或目录刷新后，下一次目录读取即得到
   * 新角标；解析失败只放弃角标，不影响模型列表本身。
   * @param provider - 要查询的供应商路由。
   * @returns 带可选 `badge` 的模型元数据。
   */
  override async listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    const models = await super.listModels(provider)
    return models.map((model) => {
      let badge: LlmModelBadge | undefined
      try {
        badge = this.badge(model)
      } catch {
        badge = undefined
      }
      return badge === undefined ? model : { ...model, badge }
    })
  }
}

/**
 * 创建直接挂载到 Harness `ctx.llm` 的原生适配器。
 * @param snapshot - 返回最近一次成功目录快照的函数。
 * @param resolveApiKey - 每次请求解析 OpenCode Go 凭据的函数。
 * @param media - 可选的宿主附件解析钩子；注入后请求历史中的图片引用会解析为实际图片内容，
 *   与宿主内置适配器的图片/文件输入行为一致。
 * @param badge - 可选的官方角标解析函数；省略时不附加角标（仍使用宿主原生渲染）。
 * @returns 可传给 `ctx.llm.registerAdapter()` 的 LLM 适配器。
 */
export function createDynamicAdapter(
  snapshot: () => CatalogSnapshot | undefined,
  resolveApiKey: ApiKeyResolver,
  media: MediaResolution = {},
  badge?: ModelBadgeResolver,
): PiAiAdapter {
  let observed: CatalogSnapshot | undefined
  let profiles: ReadonlyMap<string, ResolvedPiAiProviderProfile> = new Map([[ROUTE_ID, profileFor([])]])
  const options: PiAiAdapterOptions = {
    profiles: () => {
      const next = snapshot()
      if (next === observed) return profiles
      observed = next
      profiles = new Map([[ROUTE_ID, profileFor(next?.models ?? [])]])
      return profiles
    },
    resolveApiKey: async () => resolveApiKey(),
    auth: {
      credentials: EMPTY_CREDENTIALS,
      authContext: {
        env: async name => process.env[name],
        fileExists: async () => false,
      },
    },
    ...media,
  }
  // 不注入角标解析时保持宿主适配器的原始行为，零开销。
  if (badge === undefined) return new PiAiAdapter(options)
  return new DynamicBadgeAdapter(options, badge)
}
