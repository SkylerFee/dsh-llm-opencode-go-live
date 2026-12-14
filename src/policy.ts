import { opencodeGoProvider } from '@earendil-works/pi-ai/providers/opencode-go'
import type { Api, Model, ModelThinkingLevel } from '@earendil-works/pi-ai'

/**
 * OpenCode Go 实际承载的 pi-ai 传输协议。
 *
 * `Api` 在 pi-ai 里是开放字符串，协议集合随 pi-ai 版本演进（1.9.0 起新增
 * `google-generative-ai`）。因此这里不枚举具体协议，而是直接沿用 pi-ai 的
 * `Api`：新增协议只要 pi-ai 模型表声明了它，策略表就跟着收录，不会因为一份
 * 静态清单过期而把模型悄悄降级到通用 Completions。
 */
export type OpenCodeGoApi = Api

/** 一个模型的受版本控制调用策略。 */
export interface OpenCodeGoPolicy {
  api: OpenCodeGoApi
  baseUrl: string
  /** 能力未知时保持 false，要求来源明确声明工具调用。 */
  supportsTools: boolean
  contextWindow?: number
  maxTokens?: number
  input?: ('text' | 'image')[]
  reasoning?: boolean
  thinkingLevelMap?: Partial<Record<ModelThinkingLevel, string | null>>
  compat?: Model<Api>['compat']
}

const DEFAULT_BASE_URL = 'https://opencode.ai/zen/go/v1'

const DEFAULT_POLICY: OpenCodeGoPolicy = Object.freeze({
  api: 'openai-completions',
  baseUrl: DEFAULT_BASE_URL,
  supportsTools: false,
})

/**
 * pi-ai OpenCode Go Provider 声明自己实现的协议集合。
 *
 * 从 provider 的 `api` 映射派生而不是读模型表：模型表只说明当前有哪些模型，
 * provider 的映射才说明这套传输实现真的支持哪些协议。拿不到映射（pi-ai 内部
 * 结构变化）时退回模型表里出现过的协议，仍然避免硬编码。
 * @returns 该 Provider 支持的协议名集合；无法判定时为空集合。
 */
function supportedApis(): ReadonlySet<string> {
  const provider = opencodeGoProvider() as unknown as {
    api?: unknown
    getModels(): readonly { api: string }[]
  }
  const declared = provider.api
  if (typeof declared === 'object' && declared !== null) {
    const keys = Object.keys(declared).filter(key => key.length > 0)
    if (keys.length > 0) return new Set(keys)
  }
  return new Set(provider.getModels().map(model => model.api))
}

const SUPPORTED_APIS: ReadonlySet<string> = supportedApis()

/**
 * 判断某协议是否由当前 pi-ai 的 OpenCode Go 实现承载。
 * @param api - 待判定的协议名。
 * @returns 该协议受支持时为 true。
 */
function isSupportedApi(api: string): api is OpenCodeGoApi {
  return SUPPORTED_APIS.has(api)
}

function policyFromModel(model: Model<Api>): OpenCodeGoPolicy | undefined {
  if (!isSupportedApi(model.api)) return undefined
  return {
    api: model.api,
    baseUrl: model.baseUrl,
    supportsTools: false,
    contextWindow: model.contextWindow,
    maxTokens: model.maxTokens,
    input: model.input.filter((value): value is 'text' | 'image' => value === 'text' || value === 'image'),
    reasoning: model.reasoning,
    ...(model.thinkingLevelMap === undefined ? {} : { thinkingLevelMap: model.thinkingLevelMap }),
    ...(model.compat === undefined ? {} : { compat: model.compat }),
  }
}

/**
 * 以当前使用的 pi-ai OpenCode Go 模型补充已知特殊协议策略。
 * 来源目录决定成员资格；没有特殊策略的新模型使用通用 Completions 策略。
 */
export const OPEN_CODE_GO_POLICIES: Readonly<Record<string, OpenCodeGoPolicy>> = Object.freeze(
  Object.fromEntries(
    opencodeGoProvider()
      .getModels()
      .flatMap((model) => {
        const policy = policyFromModel(model)
        return policy === undefined ? [] : [[model.id, Object.freeze(policy)] as const]
      }),
  ),
)

/**
 * 查找模型的调用策略。
 *
 * 远端目录决定模型是否存在；pi-ai 表只为已知模型提供特殊协议和兼容字段。
 * 新模型默认使用 OpenCode Go 的通用 Completions 端点，避免静态表阻止目录扩容。
 * @param modelId - 来源目录模型 ID。
 * @returns 已知模型的策略或通用动态策略。
 */
export function policyFor(modelId: string): OpenCodeGoPolicy {
  return OPEN_CODE_GO_POLICIES[modelId] ?? DEFAULT_POLICY
}

/**
 * 判断已知策略在协议与端点的组合上是否自洽。
 *
 * 借鉴官方 Console 集成按 provider 分组校验的做法：同一 provider 下允许的协议由
 * 该组模型共同声明的端点决定，做不到一致时整体降级到最保守的协议，而不是让
 * 每个模型各说各话。这里只做诊断——目录成员仍由来源决定，不因策略表抖动而丢模型。
 * @param api - 待校验的 pi-ai 传输协议。
 * @param baseUrl - 该协议对应的上游端点。
 * @returns 该组合是否有一致的已知模型支撑。
 */
export function isPolicyConsistent(api: OpenCodeGoApi, baseUrl: string): boolean {
  // 通用 Completions 是默认降级目标：来源里的新模型本来就没有已知策略。
  if (api === 'openai-completions' && baseUrl === DEFAULT_BASE_URL) return true
  for (const policy of Object.values(OPEN_CODE_GO_POLICIES)) {
    if (policy.api === api) return policy.baseUrl === baseUrl
  }
  // 走到这里说明策略表里没有任何模型使用该协议：该组合没有已知端点支撑。
  return false
}

/** 将策略协议转换为 pi-ai 的 API 类型。 */
export function apiOf(policy: OpenCodeGoPolicy): Api {
  return policy.api
}
