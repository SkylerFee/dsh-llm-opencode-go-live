/**
 * 会话页模型选择器的官方角标（`LlmModelInfo.badge`）计算。
 *
 * 宿主 `ModelSelect` 只接受每个模型**一个**官方角标：文本经 `ctx.locale`
 * 解析，配色使用宿主 `Tag` 的固定语义色。插件不再通过
 * `conversation.input.model.label` 插槽自绘图标与文本——插槽是 single 贡献，
 * 会取代宿主对所有供应商的渲染，一旦插件组件出错，全部模型行一起消失。
 *
 * 角标优先表达合规信息，其次才是额度：
 * - 区域受限模型用 `warning` 角标记「区域受限」/「Region-limited」；
 * - 其余模型用 `neutral` 角标显示当前档位的额度，如「$60/月」；
 * - 免费模型（该档为 `null`）显示 `∞`；该档没有数据则不显示角标。
 *
 * 三档额度对照与其它数据属性（训练、非零保留）仍在 Models 卡片的模型列表中
 * 展示，不依赖这个角标。
 */
import type { LlmModelBadge } from '@deepseek-ai/dsh-llm'
import type { LimitPlan, ModelLimit, ModelTraits } from './limits.js'

/** 区域受限角标：与客户端 Models 卡片里的文案保持一致。 */
const REGION_LIMITED_BADGE: LlmModelBadge = {
  text: { zh: '区域受限', en: 'Region-limited' },
  tone: 'warning',
}

/**
 * 计算一个模型的官方角标。
 *
 * 角标文本必须是可展示的短文本：纯字符串或按小写语言代码索引、必须含 `en`
 * 的翻译对象。这里提供 `en` 与 `zh` 两份，其他语言由宿主回退到 `en`。
 * @param limits - 该模型的各档额度；缺失时无法显示额度。
 * @param traits - 该模型的数据属性；缺失表示上游未提供，不误报区域受限。
 * @param plan - 当前展示档位。
 * @returns 官方角标；既无区域限制也无该档额度时返回 undefined（不显示角标）。
 */
export function modelBadge(
  limits: ModelLimit | undefined,
  traits: ModelTraits | undefined,
  plan: LimitPlan,
): LlmModelBadge | undefined {
  // 合规提示优先：一个模型只有一个角标，区域受限比额度更该被看到。
  if (traits?.limitedRegions === true) return REGION_LIMITED_BADGE
  const value = limits?.[plan]
  if (value === null) return { text: '∞', tone: 'neutral' }
  if (typeof value === 'number') {
    return {
      text: { en: `$${value}/mo`, zh: `$${value}/月` },
      tone: 'neutral',
    }
  }
  // 该档未提供数据：不显示角标，界面回退为纯模型名。
  return undefined
}
