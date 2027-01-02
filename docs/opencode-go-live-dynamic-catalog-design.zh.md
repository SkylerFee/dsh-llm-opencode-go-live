# OpenCode Go Live 架构

[English](opencode-go-live-dynamic-catalog-design.md) | 中文

本文描述 `@skylerfee/dsh-llm-opencode-go-live` 当前的目录、凭据和请求链路。安装与操作步骤见[使用指南](usage.zh.md)，配置字段见该指南的[配置参考](usage.zh.md#配置参考)。

## 组件与数据流

```mermaid
flowchart LR
    A[Models.dev opencode-go 目录] --> B[source.ts 获取]
    B --> C[transform.ts 校验与转换]
    P[policy.ts 已知模型策略] --> C
    C --> D[index.ts 目录运行时]
    S[sort.ts 排序策略] --> D
    D <--> E[store.ts JSON 或内存快照]
    D --> F[provider.ts 动态 PiAiAdapter]
    F --> G[DSH llm 注册表]
    G --> H[模型选择器]
    L[插件 client.js] --> M[Models 页 footer 插槽]
    M --> N[供应商卡片与动态模型列表]
    D --> R[GET limits 只读路由]
    R --> M
    F --> Q[官方模型 badge]
    Q --> H
    I[DSH 凭据服务] --> F
    F --> J[pi-ai OpenCode Go 传输]
    J --> K[OpenCode Go API]
```

**路由归属**：插件只注册 `opencode-go-live` 路由。DSH 内置的 `opencode-go` 路由及其静态模型目录由原有插件管理，切换到它需要用户显式选模型。

**Host 侧**：`ctx.llm.registerAdapter()` 提供实际模型与调用能力。路由在目录暖机前注册，因此目录不可用时供应商仍可出现。

**浏览器侧**：插件自己的 `client.js` 只贡献两个自有插槽——通过 `settings.models.footer` 绘制供应商卡片，通过 `shell.overlay` 绘制用量悬浮层。会话页模型选择器的角标改由适配器经宿主**官方 `badge` 通道**提供（`LlmModelInfo.badge`），由宿主 `ModelSelect` 原生渲染；插件不再占用 `conversation.input.model.label` 插槽。

**卸载行为**：客户端入口随插件卸载一并移除；未安装时主库的 Models 页保持原样。

| 文件 | 职责 |
| --- | --- |
| `src/config.ts` | 解析凭据引用和目录刷新参数。 |
| `src/source.ts` | 通过 `@opencode-ai/models` 读取 Models.dev 的 `opencode-go` 提供方。 |
| `src/policy.ts` | 从当前 pi-ai OpenCode Go 模型表取得已知协议策略，为未知模型提供通用 Completions 策略。 |
| `src/transform.ts` | 校验来源模型，产出 pi-ai 模型和拒绝诊断。 |
| `src/store.ts` | 读取和保存内存或 JSON 目录快照。 |
| `src/diff.ts` | 比较前后两份目录，产出新增、更新和移除的模型。 |
| `src/limits.ts` | 从官方 inference 明细表读取各模型的套餐额度，随快照发布供界面展示。 |
| `src/vendor.ts` | 从 `canonical_model_id` 前缀推导厂商归属，供界面分组。 |
| `src/sort.ts` | 模型列表排序策略（名称/额度、正序/倒序）与配置取值校验。 |
| `src/provider.ts` | 复用 `PiAiAdapter` 和 pi-ai OpenCode Go 传输，将会话 ID 传给上游；覆写 `listModels` 附加官方 `badge`。 |
| `src/index.ts` | 注册 Cordis 插件、模型路由、刷新任务、主动刷新路由和凭据解析。 |
| `client.js` | 由插件分发的浏览器入口；在 Models 插槽中提供按需展开的密钥编辑、带瞬态结果提示的主动刷新和模型列表，并贡献帧级用量悬浮层。 |
| `src/badge.ts` | 计算会话页模型选择器的官方角标（额度或区域受限合规提示）。 |

## 目录生命周期

```mermaid
sequenceDiagram
    participant DSH as DSH llm
    participant Runtime as 目录运行时
    participant Store as 快照存储
    participant Source as Models.dev
    DSH->>Runtime: 加载插件并注册路由
    Runtime->>Store: 读取已保存快照
    Store-->>Runtime: 已校验快照或空
    opt 有可恢复快照
        Runtime->>DSH: 通知模型目录更新
    end
    opt refreshOnStart=true
        Runtime->>Source: 获取 opencode-go 目录
        Source-->>Runtime: 模型记录或错误
        alt 完整结果可发布且保存成功
            Runtime->>Store: 原子保存新快照
            Runtime->>DSH: 替换目录并通知更新
        else 获取、转换或保存失败
            Runtime->>Runtime: 保留上次成功快照并记录警告
        end
    end
```

**启动**：先恢复配置路径中的快照，再尝试网络刷新。首次刷新失败最多再重试 4 次，重试间隔 15 秒。

**定时**：随后按 `refreshIntervalMs` 轮询；值为 `0` 时不启动定时器。

**失败退避**：刷新失败会在常规间隔之前重试——等待从 `refreshRetryMinMs`（默认 1 分钟）起算，每次连续失败翻倍，直到 `refreshRetryMaxMs`（默认等于常规间隔）封顶，成功一次即回到常规间隔。

**重排时机**：排程在**每一次**刷新结束后重排，启动刷新、定时刷新与卡片上的主动刷新都一样，因此哪个入口失败，退避都生效。

**并发与卸载**：并发刷新共用同一请求；卸载时取消定时任务，中止并等待进行中的刷新。

**一轮刷新 = 一份快照**：每一轮刷新依次抓取 Models.dev 目录、官方额度端点（`limits` 与 `traits`）、完成转换与排序，然后一次性保存并发布整份快照。目录与额度/属性不分开保存、不分开发布：成功时它们同属一份新快照，任何一步失败或超时都整次失败。

**共享超时预算**：`catalog.refreshTimeoutMs`（默认 30 秒，`0` 关闭）覆盖**整次刷新**——目录抓取与额度/属性抓取共用同一个 `AbortSignal`。预算耗尽时两个请求一起被中止，整次刷新失败，不会出现「目录是新的、额度没有或还是旧的」半份快照。

**发布是原子替换**：转换完成并成功保存后，运行时一次替换整份快照，再通知 DSH 更新模型列表。后续模型查询和新请求使用新目录；已经准备的调用继续使用准备时的模型资料。

**失败保留旧快照**：来源获取、转换或保存失败时，继续使用上一次成功的目录。额度端点抓取失败、返回非 2xx、响应损坏或超时同样让整次刷新失败：上一份快照（连同它的 `limits` 与 `traits`）原样保留，模型列表与额度/属性不会只更新一半。

**空目录的两种情况**：合法空目录会清空模型；但如果来源含有条目、却全部因非弃用原因被拒绝，则保留旧快照（这更可能是来源异常，而不是真的没有模型）。

**默认路径**：bundle 把 `catalog.cachePath` 设为 Harness home 下的 `cache/opencode-go-live.json`（默认即 `~/.dsh/cache/opencode-go-live.json`，设置 `$DSH_HOME` 时位于其下），因此默认安装即跨重启持久化。手工挂载且未设置该字段时只保存于内存。

**写入方式**：先写权限为 `0600` 的临时文件，再通过 `rename` 原子替换快照。

**快照内容**：检查时间、转换后的模型和诊断；不包含 API Key、对话请求或响应。无法读取或未通过校验的快照按不存在处理。

## 主动刷新

**入口**：模型提供商卡片在模型数量旁提供主动刷新按钮，对应 `POST /api/opencode-go-live/refresh`。

**与定时刷新共用请求**：该路由等待与定时任务同一个 `refresh()`，因此在启动刷新或定时刷新进行中点击只会共用那次请求，不会并发发起第二次。

**返回内容**：相对刷新前快照的新增、更新、移除模型 id，以及新的模型总数。卡片把这三个数字渲染为瞬态提示，提示不拦截指针事件并自动消失。

**「更新」的判定**：比较以模型 id 为键；两份快照都存在的模型若名称、协议、端点、上限、输入模态、推理标记或兼容字段不同，计为更新。

刷新失败时保留旧目录并报告失败，不显示数字；没有变化时提示目录已是最新。与余额路由一样，该路由只在宿主挂载 `connection` 服务时注册，因此没有该服务的宿主上按钮会报失败，而不会阻塞卡片其余交互。

## 模型与协议

Models.dev 的 `opencode-go` 目录决定模型是否属于 live 路由。已知模型从当前 pi-ai 内置模型表继承 API 协议、端点和兼容参数；未知模型使用 OpenCode Go 的通用 OpenAI Completions 端点。目录不会把任意来源请求头或请求体字段传给上游。

**协议集合不写死**。策略表收录哪些协议，由运行时加载的 pi-ai 决定：代码读取 `opencodeGoProvider()` 声明的协议映射（取不到时退回模型表里出现过的协议），而不是维护一份静态清单。pi-ai 的 `Api` 是开放字符串，版本会引入新协议——1.9.0 就新增了 `google-generative-ai`，对应 `gemini-4-argon` 及其专属端点 `https://opencode.ai/inference/go/google/v1beta`。开发依赖因此必须与当前宿主线一致（`1.9.0`）：钉住旧版会让宿主新增协议的模型借助旧策略表静默降级到通用 Completions，界面照常显示，请求却发往错误端点。

弃用模型、无有效上下文或输出上限、缺少文本输入、无法确认工具调用能力的模型不会进入目录；被拒绝的条目产生诊断。已知策略可补充来源缺少的限制或输入类型，但来源明确声明的输入范围不会被扩大。模型价格在快照中填零，不用于计费。

被接受的模型还会额外做协议一致性检查：同一协议下端点必须一致——既要与本次刷新产出的模型彼此一致，也要与钉住的 pi-ai 策略表一致。这个检查借鉴 OpenCode Console 集成「按 provider 分组、一个协议对应一个端点」的做法，但只产出 `POLICY_GROUP_MISMATCH` 诊断而不丢模型：目录成员资格属于来源，策略表落后不应让模型凭空消失，但分歧必须能在诊断里看见。

## 数据属性标识

同一个端点的 `go` 对象还带三个布尔属性，官方 API 文档（`console/api/models`）对它们有说明：

| 字段 | 含义 | 界面呈现 |
| --- | --- | --- |
| `limited_regions` | 是否有部分国家或地区被拒绝服务 | 会话页官方 badge 显示「区域受限」；Models 卡片列表显示三角感叹号图标 |
| `training` | 提供方是否用请求数据训练模型 | 只进 Models 卡片的悬浮说明 |
| `zdr` | 是否零数据保留（Zero Data Retention） | 只进 Models 卡片的悬浮说明 |

**会话页走官方 `badge`**：适配器在 `listModels` 返回值上附加 `LlmModelInfo.badge`，区域受限模型得到 `{ text: { zh: '区域受限', en: 'Region-limited' }, tone: 'warning' }` 的角标，由宿主 `ModelSelect` 以原生 `Tag` 渲染。一个模型只有一个角标，因此受限时合规提示优先于额度。插件不再通过 `conversation.input.model.label` 插槽自绘角标与文字。

**Models 卡片保留图标与悬浮说明**：卡片是插件自己的容器，模型名后的 12px 三角感叹号 `color: inherit`（与宿主其它图标同套主题色）、默认箭头光标；悬停满 0.5 秒弹出气泡，按「区域受限 → 用于训练 → 非零保留」顺序拼接，只附加确切的属性值；移出立即隐藏。用自绘气泡而不是原生 `title`，因为原生延迟由平台决定、无法调整。

**只按 `limited_regions === true` 决定是否显示标识**。字段缺失表示上游没说，与「明确没有限制」语义不同，不能误报；`training` 与 `zdr` 不单独出标识，避免同一行堆多个图标。

**与额度独立**：`parseLimits` 分别收集额度与属性，`monthly_usage` 结构异常不会连带丢掉区域受限标识。属性同样随快照持久化，重启后仍在。

**能力边界**：API 只给布尔值，**不提供具体国家清单**。因此界面只能提示「在部分地区不可用」，无法判断当前用户是否受影响。另需注意，模型的可用性还受工作区 **Settings › Privacy › Regions** 设置影响（默认 Europe & United States），这与 `limited_regions` 是两套机制。

## 套餐额度

模型列表按官方三档订阅（Go / Go Plus / Go Teams）并列显示每个模型的月度额度，数据来自 `GET https://opencode.ai/inference/go/v1/models` 的 `go.monthly_usage`——这正是官网 Limits 表格自己使用的端点，无需鉴权。额度是「该模型每月约合多少美元用量」的等值额度，不是账户余额，因此界面统一带 `$n/月` 而不是裸数字。

额度与数据属性不是独立于目录的旁路数据：它们与模型目录同属一份快照，在同一轮刷新里一起抓取、一起校验、一起发布，并共享同一个超时预算（见上文「目录生命周期」）。额度端点抓取失败、字段改名导致响应解析失败、返回非 2xx 或超时时，整次刷新失败并保留上一份完整快照，模型列表与额度/属性不会只更新一半；旧快照自带 `limits`/`traits` 的格式差异（如升级前保存的旧快照没有这两个字段）仍按可选字段处理。`null` 表示该档不计量（免费模型），显示 `∞`；某档缺失同样显示横杠。额度不单独发起请求。

**会话页通过官方 `badge` 显示单档额度**：适配器 `listModels` 时按当前档位（插件配置 `limitPlan`：`go` / `go-plus` / `go-teams`，默认 `go`，由 Models 卡片的单选控件读写）为模型附加 `badge`，如 `{ en: '$60/mo', zh: '$60/月' }`、`tone: 'neutral'`；宿主 `ModelSelect` 在 trigger（名称前）、menu 与 option（名称后）用原生 `Tag` 渲染。切换档位后宿主 `settings/document-updated` 触发目录刷新，下一次 `listModels` 即返回新档位角标，无需重启。免费模型显示 `∞`，该档没有数据时不附加 `badge`（回退为纯模型名）。区域受限模型的 `warning` 角标优先于额度。

**为什么不做三档对照**：触发器宽度上限只有 360px，三档并列（约 170px）必然截断。三档对照是 Models 页模型列表的职责。

**回归保护**：插槽贡献会取代宿主内置的「名称 + 角标」渲染，而此前插件自绘的角标/图标一旦崩溃会导致全部模型行消失。改走官方 `badge` 后，渲染完全由宿主负责，插件只提供数据，不再影响其他供应商模型行的显示。

**`/model` 弹窗不显示额度**：斜杠命令的行走命令弹窗自己的渲染 API（`popupSelect`），也不渲染 `badge`。`SelectOption` 只有 `id`/`label`/`badge`/`detail`/`group`/`active`/`confirmation` 七个字段且渲染端硬编码，插件既无注册点，也无法重复注册同名命令。

**厂商来源**：取自 models.dev 的 `canonical_model_id` 前缀（如 `moonshotai/kimi-k3`），内部代号经 `src/vendor.ts` 映射为可读名（`moonshotai` → Moonshot、`zhipuai` → Z.ai）。缺少 `canonical_model_id` 的模型照常进入目录，只是不参与分组。

**分组只影响展示**：模型成员资格仍由远端目录决定。分组之间按模型数降序排列，无归属的归入「其他」并排在最后。

**组内顺序**：由配置 `sort` 决定，详见[模型排序](#模型排序)。

**排序为何在 `src/index.ts`**：按额度排序需要额度表，而额度与目录在同一轮刷新里分别抓取，只有运行时同时握有两者。快照顺序就是所有界面看到的顺序，因此会话页模型选择器、Models 卡片列表与 `/model` 弹窗共用同一份顺序。排序只作用于 `opencode-go-live` 自己的模型，其他供应商的顺序不受影响。

## 模型排序

模型列表的顺序由配置 `sort` 决定，取四个值之一：

| 值 | 含义 |
| --- | --- |
| `name-asc`（默认） | 按显示名正序，忽略大小写，同名回退到模型 id |
| `name-desc` | 按显示名倒序 |
| `quota-asc` | 按当前档位额度从低到高 |
| `quota-desc` | 按当前档位额度从高到低 |

`quota-*` 只跟随 `limitPlan` 当前那一档：换档位后按额度排序的结果也会跟着变，否则看到的数字与排序依据不是同一列。免费模型的 `null` 在排序里视为正无穷（它确实是最高额度）；**该档完全没有数据的模型始终排在最后**，正序倒序都一样——它们没有可比较的数值，混在中间会让顺序看起来毫无规律。

### 生效范围

| 维度 | 由谁决定 |
| --- | --- |
| 每个厂商分组**内部**的模型顺序 | 配置 `sort` |
| 厂商分组**之间**的顺序 | 模型数降序（无归属的「其他」排最后） |
| 其他 provider 的模型顺序 | 各自的适配器，不受本插件影响 |

会话页模型选择器按 provider 分组，因此 `sort` 同样只在组内体现。

### 实现位置

排序发生在 `src/index.ts` 的刷新流程里，不是 `src/transform.ts`：按额度排序需要额度表，而额度与目录在同一轮刷新里分别抓取，只有运行时同时握有两者。快照顺序就是所有界面看到的顺序，因此会话页模型选择器、Models 卡片列表与 `/model` 弹窗自动一致。

### 配置校验与降级

配置非法时 `resolveConfig` 明确拒绝（不静默回退）；运行时读取抛错则回退到 `name-asc`，不让一次配置异常连带丢掉整份目录。

## 凭据与请求

```mermaid
sequenceDiagram
    participant UI as Models 设置页
    participant Caller as 模型调用方
    participant Credentials as DSH 凭据服务
    participant Adapter as Live 适配器
    participant PiAi as pi-ai OpenCode Go
    participant API as OpenCode Go API
    UI->>Credentials: 按 apiKeyEnv 引用保存 API Key
    Caller->>Adapter: 发起模型调用
    Adapter->>Credentials: 每次调用解析当前引用
    Credentials-->>Adapter: API Key 或缺失
    alt 有有效 API Key
        Adapter->>PiAi: 模型、消息与会话 ID
        PiAi->>API: 对应协议请求与 x-opencode-session
        API-->>PiAi: 流式响应
        PiAi-->>Adapter: DSH 流事件
    else 凭据缺失
        Adapter-->>Caller: MISSING_CREDENTIAL
    end
```

**引用名**：`apiKeyEnv` 是凭据引用名称，默认 `OPENCODE_GO_LIVE_API_KEY`。该默认名刻意不同于 Models 页为内置 `opencode-go` 路由派生的 `OPENCODE_GO_API_KEY`，两条路由不会解析同一条凭据记录。

**不落盘**：配置和目录缓存均不保存密钥值。

**写入与读取**：插件卡片从 DSH 设置描述读取当前引用，再通过凭据服务写入密钥；适配器在每次请求时解析当前引用。凭据缺失或服务不可用时返回 `MISSING_CREDENTIAL`。

**会话标识**：三个受支持的请求协议均从 DSH 会话 ID 设置 `x-opencode-session`，供上游识别同一对话。

**凭据也决定可见性**：在宿主线（`@deepseek-ai/dsh-llm-pi-ai@0.4.0-rc.1`）上，`PiAiAdapter.listModels` 会先解析 API Key，解析失败（`MISSING_CREDENTIAL`）时返回空列表。因此凭据未配置的路由仍会注册并出现在 `ctx.llm.listProviders()`，但不声明任何模型；宿主内置路由共用同一适配器，行为一致。

**无需重新注册**：该检查在每次调用时执行，因此保存密钥后模型重新可见，无需重新注册路由，也不会再发布一次拓扑通知。

**图片来源**：复用宿主的 durable 附件服务。适配器在请求时解析宿主 `attachments` 服务（以及用于只读路径桥接的 `fs` 服务），因此请求历史中的图片引用——`read_image` 工具结果或粘贴的截图——会按 profile 的请求图片预算解码缩放后作为图片内容发送，与内置路由完全一致。

**未挂载附件服务**：携带图片的请求以 `UNSUPPORTED_CONTENT`（`pi-ai image input requires the durable attachment service`）失败，而不是静默丢弃图片。

**文件附件**：在任何路由上都不会以原始字节发送；请求组装层把每个文件块投影为确定性句柄文本（名称、字节数和只读保存路径）。

**输入模态**：取远端目录 `modalities.input` 与 `text`、`image` 的交集；未声明图片输入的模型收到纯文本图片占位。

**输出上限兜底**：宿主回放历史 assistant 消息时会把审计记录的 usage 置零，pi-ai 只能按字符估算上下文。长会话的真实输入可能尚未占满窗口，估算却已越过 clamp 阈值，`clampMaxTokensToContext` 会把 `max_tokens` 压到不可用值，导致回复立刻以 `max-tokens` 结束，压缩摘要也报 `summarization truncated at the token cap`。插件的动态 Provider 在 `streamSimple` 转发前检测本次夹紧结果：当它低于 `min(调用方上限, 32768)`（调用方声明低于 1024 的小上限除外）时，为本次请求派生一个带更大 `contextWindow` 的临时模型副本，并把恢复后的输出上限传给 `streamSimple`，同时写一条 `pi-ai clamped max_tokens` warn 日志。注册给宿主的模型元数据、目录快照与压缩阈值都不变；正常上下文下请求原样转发，不产生额外字段。

## 故障与边界

| 情况 | 行为 |
| --- | --- |
| 首次启动没有可恢复目录且来源不可用 | 供应商可见，但没有 live 模型可选；查看启动日志中的刷新警告。 |
| 后续目录刷新失败 | 保留最近一次成功快照；不会自动改走内置 `opencode-go`。 |
| 有模型但 API Key 缺失 | 请求返回 `MISSING_CREDENTIAL`；先在 Models 设置页保存密钥。 |
| 上游拒绝或限流 | pi-ai 返回相应调用错误；目录刷新与 API 请求是两条独立链路。 |
| `opencode-go-live` 被其他适配器占用 | 注册失败；一个路由只能由一个适配器持有。 |
| 请求历史携带图片但未挂载附件服务 | 调用以 `UNSUPPORTED_CONTENT` 失败；挂载宿主附件服务或保持请求纯文本。 |

**必需服务**：DSH 的 `llm`、`credentials`。插件卡片还需要 `settings` 服务及 Models 页的 `settings.models.footer` 插槽。

**可选服务**：挂载了宿主 `attachments` 服务（及用于只读路径桥接的 `fs` 服务）时，图片输入会使用它们。

**边界**：目录刷新使用公开的 Models.dev 来源，不验证密钥是否有 OpenCode Go API 调用权限；能列出模型不等于请求已经成功。
