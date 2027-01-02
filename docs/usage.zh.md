# 使用 OpenCode Go Live

[English](usage.md) | 中文

本指南适用于已安装 DeepSeek Harness 的 Web profile。插件提供独立的 `opencode-go-live` 路由，安装后可在 DSH 的 Models 供应商页面配置 API Key，并在模型选择器中选择动态目录模型。

## 准备与安装

**运行环境**：Node.js 22.19 及以上（pi-ai 声明的最低版本）、pnpm，以及 0.1.7-rc.1 及以上的 DeepSeek Harness Web profile。DSH 的 Web profile 必须能正常启动。

**harness peer 依赖**（只声明下限）：

| 包 | 范围 |
| --- | --- |
| `@deepseek-ai/cordis` | `~4.0.4 \|\| ~4.0.5-alpha.1 \|\| ~4.1.0 \|\| ~4.2.0-alpha.1 \|\| ~4.3.0`（保留上界） |
| `@deepseek-ai/dsh-credentials` | `>=0.1.7-rc.1` |
| `@deepseek-ai/dsh-llm` | `>=0.1.7-rc.1` |
| `@deepseek-ai/dsh-llm-pi-ai` | `>=0.1.7-rc.1` |
| `@deepseek-ai/dsh-settings` | `>=0.1.7-rc.1` |

宿主用 `includePrerelease: true` 判定 peer。四个 harness peer 没有上界，版本通过检查不代表实际接口一定兼容；Cordis 保留上界，因为那边的大版本变动属于协议变更，范围逐条列出宿主发布过的版本线（只写 `~4.2.0` 会拒绝 dsh 0.2.3-alpha.2 至 alpha.4 所用的 `4.2.0-alpha.x`）。

**pi-ai**：宿主还需提供 `@earendil-works/pi-ai` `^0.87.1 || ^1.0.0`。DSH 在运行时将该 peer 解析到宿主的 pi-ai，链接源码目录安装时也适用；该范围同时覆盖 0.87.1 线和宿主实际提供的 1.x 构建（1.0.2、1.1.0、1.9.0、1.11.0）。插件的 pi-ai `1.11.0` 开发依赖用于独立构建和测试，并让策略表与当前宿主线保持同步。

**宿主 API 迁移**：插件对每一项迁过位置的 API 按能力探测，而不是按版本号分支。

| 能力 | 较早的宿主 | 较新的宿主 |
| --- | --- | --- |
| API Key 合法性 | `dsh-llm` 的 `assertUsableApiKey`（至 0.2.2-rc.1） | `dsh-credentials` 的 `normalizeApiKey`（0.2.3-alpha.1 起） |
| 客户端模型目录 | `remote.session.modelCatalog()`（至 0.2.3-alpha.3） | `remote.models.catalog()`（0.2.3-alpha.4 起） |

### 从 npm 安装

推荐从 npm 安装。使用已安装的 `dsh` CLI，将已发布的包加入 Web profile：

```sh
dsh plugin --profile web add @skylerfee/dsh-llm-opencode-go-live
```

不指定版本或标签时安装 `latest`。固定本次发布版本时，在包名后加 `@0.5.4`。安装后重启 Web profile。

从源码运行 DSH 时，在 DSH 仓库根目录执行：

```sh
pnpm dsh plugin --profile web add @skylerfee/dsh-llm-opencode-go-live
```

安装会做三件事：

1. 把包内 `cordis.patch.yml` 加入 Web profile 的 bundle 层；
2. 设置默认凭据引用 `OPENCODE_GO_LIVE_API_KEY`；
3. 把目录快照放在 Harness home 的 `cache/opencode-go-live.json`（默认即 `~/.dsh/cache/opencode-go-live.json`，设置 `$DSH_HOME` 时位于其下）。

安装不会更改默认模型。安装或更新 bundle 后需重启 Web profile；从源码运行 DSH 时，主仓库需要已有构建产物。

### 从源码安装

开发或调试插件时，在 DSH 仓库根目录执行以下命令，将默认的 `main` 分支克隆到 DSH 同级目录、构建并安装。已有处于 `main` 分支的源码 checkout 时，跳过克隆命令，并在后续命令中使用该目录的路径：

```sh
git clone https://github.com/SkylerFee/dsh-llm-opencode-go-live.git ../dsh-llm-opencode-go-live
pnpm --dir ../dsh-llm-opencode-go-live install
pnpm --dir ../dsh-llm-opencode-go-live run check
pnpm dsh plugin --profile web add ../dsh-llm-opencode-go-live
```

profile 会将插件记为指向源码目录的 `link:` 依赖，因此要保留该目录。随后确认 profile 能访问构建后的入口文件：

```sh
ls ~/.dsh/profiles/web/node_modules/@skylerfee/dsh-llm-opencode-go-live/lib/index.js
```

如果设置了 `DSH_HOME`，则在该目录下的 `profiles/web/node_modules/` 中检查。

如果希望安装后不依赖源码目录，可在已构建的插件目录运行 `pnpm pack`，再从 DSH 仓库根目录执行 `pnpm dsh plugin --profile web add /absolute/path/to/skylerfee-dsh-llm-opencode-go-live-0.5.4.tgz` 安装生成的 tarball。

已安装 `dsh` CLI 的环境，也可在 DSH 仓库根目录将最后一行改为 `dsh plugin --profile web add ../dsh-llm-opencode-go-live`。

#### 已装 npm 版时切换到本地构建

**必须先移除再安装**：宿主的插件管理在 HMR 可用时会把「已在依赖里」的包判为已安装（`already-installed`），直接 `add` 会被拒绝。

**`--profile` 取值**：实际在跑的 profile——桌面应用是 `desktop`，Web 客户端是 `web`。

```sh
# 1) 构建本地插件；产物 lib/ 在 .gitignore 内，由构建生成
cd /path/to/dsh-llm-opencode-go-live
pnpm install
pnpm run check

# 2) 切换到本地目录。没有 dsh CLI 时，直接调用 DSH 源码里的 CLI 入口，
#    它把参数转发给 profile 目录的 pnpm
DSH_CLI=/path/to/deepseek-harness/apps/cli/lib/bin.js
node "$DSH_CLI" plugin --profile desktop remove @skylerfee/dsh-llm-opencode-go-live
node "$DSH_CLI" plugin --profile desktop add /path/to/dsh-llm-opencode-go-live
```

profile 会把插件记为指向源码目录的 `link:` 依赖（`node_modules` 里是软链）。确认指向后，**完全退出宿主再启动**；之后改动代码只需重新 `pnpm run build` 并重启宿主：

```sh
readlink ~/.dsh/profiles/desktop/node_modules/@skylerfee/dsh-llm-opencode-go-live
```

也可以先 `pnpm pack` 再安装生成的 tarball（`add /absolute/path/to/skylerfee-dsh-llm-opencode-go-live-0.5.4.tgz`）。这种安装记录的是 `file:` 依赖、目录是实体副本，因此 **tarball 必须留在原位置**——不要放在会被清理的临时目录（例如 `tmp/`）里，否则下次 `pnpm install` 会因找不到文件而失败。

验证完成后，若想回到 npm 版：

```sh
node "$DSH_CLI" plugin --profile desktop remove @skylerfee/dsh-llm-opencode-go-live
node "$DSH_CLI" plugin --profile desktop add @skylerfee/dsh-llm-opencode-go-live@0.5.4
```

同样的安装与启用流程也可以在 Web 客户端的插件页完成：

![在 Web 客户端的插件页安装并启用插件](img/install-plugin.gif)

## 配置密钥并使用模型

1. 启动 Web profile，打开 **Settings → Models**，找到由插件提供的 **OpenCode Go (Live)** 卡片。
2. 卡片默认只显示密钥状态和模型列表；点击“编辑”后在 **API Key** 输入框填写 OpenCode Go 密钥并应用，或点击“取消”放弃输入。密钥写入 DSH 凭据服务，页面不会回显已保存的值；状态提示表示已确认该引用有凭据。
3. 等待动态目录加载，展开卡片的模型列表，或在模型选择器查看 `opencode-go-live` 下的模型。选择其中一个模型发起对话；需要作为默认模型时，在 DSH 的默认模型设置中选择该路由和模型。
4. 展开模型列表可以看到每个模型在 Go / Go Plus / Go Teams 三档下的月度额度（形如 `Go $15/月 · Plus $60/月 · Teams $20/月`）。这是等值额度不是账户余额；免费模型显示 `∞`，上游未提供的档位显示横杠。
5. 需要立即核对上游目录变化时，点模型数量旁的“刷新模型列表”。刷新完成后会出现瞬态提示，给出新增、更新、移除的模型数量（没有变化时提示已是最新）；刷新失败会保留上次成功目录并提示失败。刷新进行中按钮显示“刷新中…”并置灰。

模型目录来自 Models.dev，获取目录不需要 API Key；真正请求 OpenCode Go API 时才会解析密钥。选择模型后若仍无法调用，请按下方[排查](#排查)先区分凭据错误与上游响应。

![在 OpenCode Go (Live) 卡片中保存密钥并在模型选择器中选择 live 模型](img/add-key.gif)

![在模型数量旁点击「刷新模型列表」，完成后提示新增、更新、移除的模型数量](img/refresh.png)

展开模型列表后，模型按厂商分组，组头是厂名与模型数量，组内顺序由卡片上的**模型列表排序**决定（默认按名称正序）；每个模型下方一行显示它在 Go / Go Plus / Go Teams 三档下的月度等值额度：

![模型列表按厂商分组，每行显示三档月度额度；免费模型显示 ∞](img/model-list.png)

### 卡片上的两个设置

![卡片上的「模型选择器额度档位」与「模型列表排序」两个下拉框，以及各自的说明文字](img/model-setting.png)

#### 模型选择器额度档位（`limitPlan`）

决定会话页模型选择器显示哪一档额度：单选 **Go** / **Go Plus** / **Go Teams**，默认 **Go**。

- 只影响会话页的模型按钮与模型行；Models 页的模型列表仍并列显示三档。
- 该档额度取不到时不显示角标，回退为纯模型名；免费模型（该档为 `null`）显示 `∞`。
- 会话页角标由适配器通过宿主**官方 `badge`** 提供，由宿主 `ModelSelect` 原生渲染（`Tag` 样式）。切换档位后宿主会自动刷新目录并取到新档位角标。
- 区域受限模型优先显示警示色角标「区域受限」，不再叠加额度。

#### 模型列表排序（`sort`）

决定模型的显示顺序：

| 取值 | 含义 |
| --- | --- |
| `name-asc`（默认） | 名称正序，忽略大小写 |
| `name-desc` | 名称倒序 |
| `quota-asc` | 额度从低到高 |
| `quota-desc` | 额度从高到低 |

- 额度排序跟随**模型选择器额度档位**当前那一档；换档位后顺序也跟着变。
- 该档没有数据的模型始终排在最后。
- 只作用于本插件的模型，其他供应商的顺序不受影响。
- 切换后会立即请求一次目录刷新，新顺序马上生效。

会话页的模型菜单里，每个模型名后都会带上所选档位的额度（下图档位为 Go，排序为默认的名称正序）。这是官方 `badge` 在宿主原生 `ModelSelect` 里的渲染：

![会话页模型菜单：每个模型后显示所选档位的月度额度](img/model-select.png)

输入框的模型按钮也会带同一份额度，形如 `$100/月  DeepSeek V4.1 Flash 1214`（官方 `badge` 在 trigger 位置渲染于名称之前）：

![输入框的模型按钮显示模型名与所选档位额度](img/session-model.png)

额度角标不收缩，窄窗口下先截断模型名而不是金额。`/model` 斜杠命令的行不渲染官方 `badge`，因此那里不显示额度。

### 数据属性标识

在部分国家或地区不可用的模型，会话页模型选择器里会显示一个警示色（`warning`）角标「区域受限」，由宿主官方 `badge` 原生渲染。

在 **Models 卡片的模型列表**里，模型名后仍保留 **三角感叹号图标**（颜色跟随所在行文字色）；把指针停在图标上约 0.5 秒，会显示该模型的合规说明：

- **区域受限**：该模型在部分国家或地区不可用。
- **用于训练**：提供方会用你的请求内容训练模型。
- **非零保留**：提供方会保留请求数据，保留时长因提供方而异。

后两项只在模型确实具有该属性时才出现在提示里，它们**不单独出图标**——一行堆多个图标反而看不清。

会话页不再显示三角图标，而是显示「区域受限」文字角标，且**不提供悬浮说明**。需要看完整合规说明（用于训练、非零保留）时回到 Models 卡片。
- **区域受限看不到具体范围**：官方接口只给出「是/否」，不提供国家清单，因此插件无法判断你当前是否受影响。若模型在本机不可用，更可能是工作区 **Settings › Privacy › Regions** 设置导致的（默认只允许 Europe & United States），这与「区域受限」是两套机制。

## 用量悬浮窗

卡片中的**显示用量悬浮窗**开关控制右下角的用量控件，写入插件配置 `showBalanceOverlay`。

- **默认开启**：新装即显示，重启 profile 后保持。
- **读取不到时按开启处理**（例如尚未写入过配置）。

用量控件有三种形态，由指针与按钮驱动：

| 形态 | 外观 | 内容 | 按钮 |
| --- | --- | --- | --- |
| **收缩态**（默认） | 圆环胶囊 | 圆环弧长即 5 小时窗口的已用占比，右侧文字如 `Go-38%` | 无 |
| **长条态**（悬停） | 横向胶囊 | `Go` + 进度条 + 百分比 | 展开、固定、刷新、关闭 |
| **完整态**（点展开） | 卡片 | 三个计费窗口 + 更新时间 + 调整手柄 | 收起、固定、刷新、关闭 |

**收缩态**（默认）：圆环弧长即已用占比，右侧文字给出精确数字，不显示任何按钮。

![收缩态：圆环胶囊显示 Go-2%](img/default-ring.png)

**长条态**（鼠标移入收缩态后）：`Go` + 进度条 + 百分比，右侧为展开、固定位置、刷新、关闭四个按钮。主体是纯展示，点它不会展开。

![长条态：Go + 进度条 + 百分比与四个操作按钮](img/hover-ring.png)

**完整态**（点「展开」后）：按 5 小时、本周、本月三个窗口显示用量与重置倒计时，底部是更新时间；标题栏按钮变为收起、固定位置、刷新、关闭。

![完整态：三个计费窗口与更新时间](img/full-card.png)

> 下面的动图记录的是**旧版**「徽章 ↔ 完整面板」两态交互，与当前三态不同，仅作历史对照保留。当前形态以上方三张截图为准。

![用量悬浮窗旧版徽章展开为完整面板](img/usage-view.gif)

**颜色与降级**：

| 状态 | 表现 |
| --- | --- |
| 充裕 | 绿色 |
| ≥80% | 琥珀色 |
| `rate-limited` | 错误色 |
| 没有数据 | 只画底轨，文字显示 `Go-…` |
| 查询失败 | 文字显示 `Go-⚠` |

圆环的**进度弧**含义与完整面板一致。**底轨**使用中性灰，深浅两种主题下都能看出完整的圆；横条进度条的底轨同样是中性灰，未填充部分在浅色主题下也可见。

| 操作 | 行为 |
| --- | --- |
| 鼠标移入收缩态 | 升为长条态，四个操作按钮全部出现。 |
| 鼠标移出长条态 | 自动回到收缩态。 |
| 点击「展开」按钮 | 进入完整态，显示三个计费窗口。长条主体是纯展示，点它不会展开——**进入完整态只有这一个入口**。 |
| 鼠标移出完整态 | **不收起**。完整态用于阅读三个窗口，只有点「收起」才降级。 |
| 点击「收起」 | 回到长条态；此时指针若仍在控件上就停在长条态，移出后才回到收缩态。 |
| 点击／Enter／空格 收缩态 | 进入长条态。触摸设备没有 hover，这是唯一入口。 |
| 拖动任一形态（未固定时） | 移动位置；完整态内除按钮、调整手柄以外的区域都可拖。拖动结束后的点击不会被当成点击。 |
| 点击固定位置按钮 | 锁定／解除锁定当前位置。图标为矢量图钉：**实心=已固定，空心=未固定**，**默认不固定**。固定后三种形态都不能再拖动。 |

「展开／收起」按钮的图标是矢量方框加箭头：长条态箭头**指向外**（展开），完整态箭头**指向内**（收起）。它与「固定位置」互不影响——前者决定形态，后者决定位置能否拖动。

完整面板展示 OpenCode Go 订阅在三个计费窗口中的用量：

| 窗口 | 含义 |
| --- | --- |
| 5 小时 | 滚动窗口，额度为月额度的 20%。 |
| 本周 | 周窗口，额度为月额度的 50%。 |
| 本月 | 月窗口，额度为 100%；用尽即进入 `rate-limited`。 |

每行显示百分比、进度条与重置倒计时；进度条在接近上限时转为琥珀色，进入 `rate-limited` 后转为错误色。

面板标题栏的按钮：

| 按钮 | 行为 |
| --- | --- |
| 展开／收起 | 在长条态与完整态之间切换，与长条态上的按钮是同一个状态。 |
| 图钉 | 固定／解除固定位置，与长条态上的按钮是同一个状态。 |
| ⟳ 刷新 | 立即重新查询。按钮只有两种状态：可点、**刷新中…**（图标换成旋转的加载动画、按钮置灰，直到拿到结果或 20 秒兜底超时后退出动画）。**动画一结束按钮立刻恢复可点**——没有冷却等待，连续刷新之间只限制「同时只允许一个请求」。系统开启「减少动态效果」时图标不再旋转，但仍显示加载图标与「刷新中…」。 |
| × 关闭 | 把插件配置的 `showBalanceOverlay` 写成 `false`，**模型页卡片里的开关同步关闭**；要重新显示，请在卡片中重新打开开关。 |

### 按钮悬浮提示

把指针停在用量悬浮窗的图标按钮上，约 0.2 秒后按钮下方会出现提示气泡，说明该按钮的作用（固定位置、展开／收起、刷新、关闭）。提示用插件自绘气泡而不是浏览器原生提示，因此出现更快、样式与主题一致。

移开指针或按下按钮时提示立即消失；禁用的按钮（例如刷新进行中的刷新按钮）不会弹出提示。调整面板大小的右下角手柄仍使用浏览器原生提示。

### 调整面板大小

展开面板的右下角有一个调整手柄（两条斜线，指针为斜向缩放）：

| 操作 | 行为 |
| --- | --- |
| 拖动手柄 | 同时改变面板宽度与高度；手柄拖到任意位置都不会移动面板本身。 |
| 方向键（手柄聚焦时） | ←／→ 改宽度，↑／↓ 改高度，每次 16px。 |
| 尺寸限制 | 最小 200×120，最大 480×520；视口更小时上限进一步收缩（保留 24px 边距），永远不会小于最小值。 |

**默认尺寸**：宽度 264px、高度随内容自适应。一旦调整过，宽高都会固定下来，超出部分在内容区内部滚动（标题行与手柄始终可见）。

**持久化范围**：

| 项目 | 存放位置 |
| --- | --- |
| 位置、固定位置、尺寸 | 浏览器 `localStorage` 的 `opencode-go-live.overlay.pos`／`.pinned`／`.size` |
| 是否展示 | 插件配置 `showBalanceOverlay` |
| 当前形态 | 不持久化，重新加载后总是从收缩态开始 |

尺寸手工改坏或换了更小的窗口后，会在挂载时收敛到合法区间。形态由指针与按钮驱动。

### 数据来源

宿主用 `apiKeyEnv` 引用的凭据向 `https://opencode.ai/zen/go/v1/usage` 发起请求，只把归一化的用量结果交给浏览器——**API Key 不会离开宿主进程**。浏览器侧通过 `GET /api/opencode-go-live/balance` 读取该结果。

该端点未出现在 OpenCode 公开文档中，属于上游实现约定；若上游调整端点，用量面板会显示查询失败，而不会影响模型调用。

### 查询时机

- 面板挂载时查询一次；
- 之后每 5 分钟自动刷新；
- 也可以点刷新按钮手动查询（10 秒内不会重复发起）；
- 密钥更新后自动重新查询。

## 配置参考

bundle 自带的 `cordis.patch.yml` 已把 `catalog.cachePath` 设为 `dshHomePath('cache', 'opencode-go-live.json')`，因此默认安装即持久保存目录。手工挂载 Cordis 插件时，可在所属配置中使用以下字段；`apiKeyEnv` 填凭据引用名称，不填密钥值：

```yaml
llm-opencode-go-live:
  apiKeyEnv: OPENCODE_GO_LIVE_API_KEY
  catalog:
    cachePath: /absolute/path/to/opencode-go-live.json
    refreshOnStart: true
    refreshIntervalMs: 600000
    refreshTimeoutMs: 30000
    refreshRetryMinMs: 60000
    refreshRetryMaxMs: 600000
  showBalanceOverlay: true
  limitPlan: go
  sort: name-asc
```

#### 凭据

| 字段 | 默认值 | 作用 |
| --- | --- | --- |
| `apiKeyEnv` | `OPENCODE_GO_LIVE_API_KEY` | 每次模型调用时由 DSH 凭据服务解析的引用；与内置 `opencode-go` 路由使用的引用相互独立。 |

#### 目录缓存

| 字段 | 默认值 | 作用 |
| --- | --- | --- |
| `catalog.cachePath` | `dshHomePath('cache', 'opencode-go-live.json')` | 绝对路径；bundle 默认指向 Harness home 下的 `cache/opencode-go-live.json`（默认即 `~/.dsh/cache/opencode-go-live.json`，设置 `$DSH_HOME` 时位于其下），目录由此跨重启恢复。只有手工挂载且不设置该字段时才仅保存在内存。 |

#### 刷新调度

| 字段 | 默认值 | 作用 |
| --- | --- | --- |
| `catalog.refreshOnStart` | `true` | 启动时从 Models.dev 刷新目录。 |
| `catalog.refreshIntervalMs` | `600000`（10 分钟） | 后续刷新间隔，单位毫秒；`0` 禁用定时刷新。调低它会按比例增加对 Models.dev 的请求量。 |
| `catalog.refreshTimeoutMs` | `30000` | 整次目录刷新的共享超时预算，单位毫秒；目录与额度/属性抓取共用这一份预算，耗尽时整次刷新失败并保留上一份快照。`0` 禁用超时。 |
| `catalog.refreshRetryMinMs` | `60000` | 刷新失败后首次重试的等待，单位毫秒；每次连续失败翻倍。`0` 表示立即重试。 |
| `catalog.refreshRetryMaxMs` | `refreshIntervalMs` | 该退避的等待上限，单位毫秒；默认等于常规间隔，避免失败后反而比定时刷新更少尝试。 |

#### 界面展示

| 字段 | 默认值 | 作用 |
| --- | --- | --- |
| `showBalanceOverlay` | `true` | 是否显示用量悬浮窗；由 Models 卡片内的开关读写，Host 运行时不读取该值。 |
| `limitPlan` | `go` | 会话页模型选择器显示哪一档额度，取值只能是 `go`、`go-plus`、`go-teams`；由 Models 卡片内的选择框读写。Host 运行时也读取它：`quota-*` 排序与模型官方 `badge` 的额度都以这一档为准。未知档位会让配置解析失败而不是静默回退。 |
| `sort` | `name-asc` | 模型列表排序：`name-asc`／`name-desc`／`quota-asc`／`quota-desc`；由 Models 卡片内的选择框读写，排序在目录刷新时作用于快照，因此对会话页选择器、Models 卡片与 `/model` 弹窗同时生效。未知取值会让配置解析失败。 |

目录字段由插件配置管理，插件的 Models 卡片编辑 API Key、切换用量悬浮窗开关、选择额度档位与排序方式，并可主动刷新模型目录。刷新开始前会尝试恢复快照；刷新失败（包括额度/属性抓取失败或共享超时预算耗尽）整次保留最近一次成功快照，模型与额度同进同退。API Key 不会写入目录快照。

## 排查

| 现象 | 检查与处理 |
| --- | --- |
| 看不到 OpenCode Go (Live) 供应商 | 检查插件是否安装在当前 `web` profile，重启该 profile，并查看启动日志中的插件加载错误。 |
| 插件装上了但供应商始终不出现，且装出的包缺少 `lib/index.js` | 在源码目录运行 `pnpm run check` 完成构建，再重新安装该目录，或打包并安装生成的 tarball。 |
| 供应商可见但没有 live 模型 | 检查 DSH 进程能否访问 Models.dev；首次加载没有快照时会保持空目录，启动刷新失败会写入警告。 |
| 返回 `MISSING_CREDENTIAL` | 在插件的 Models 卡片保存 API Key；确认运行中的 DSH 使用同一 profile 和凭据引用。若从默认引用为 `OPENCODE_GO_API_KEY` 的旧版本升级，需要为本卡片重新填写一次密钥。 |
| 模型可选但 API 调用失败 | 目录加载与模型调用相互独立。查看 DSH 的调用错误和服务日志，按错误码区分认证、权限、限流和网络问题；不要在日志或工单中粘贴密钥。 |
| 回复只有 1 个 token 就以 `max-tokens` 结束，或压缩摘要报 `summarization truncated at the token cap` | 长会话的历史 usage 被宿主回放时置零，pi-ai 改用字符估算并可能把输出上限压到不可用值。插件会检测这次异常夹紧，仅对本次请求使用加大的临时上下文窗口恢复可用输出上限，并在日志中写入 `pi-ai clamped max_tokens` 警告；注册的模型窗口与目录不受影响。若仍出现，继续用新会话或先缩短上下文排查，并记录该警告。 |
| 刷新后仍显示旧模型 | 查看刷新警告；来源失败、全无效或快照保存失败时，插件保留上次成功目录。 |
| 开关已打开但看不到悬浮窗 | 悬浮窗挂在浏览器帧的浮层上，请确认当前页面是 Web 客户端而不是终端会话；若是点过面板的 × 关闭，模型页开关会同步变成关闭，重新打开该开关即可。 |
| 只看到右下角一个小圆环 | 这是默认的收缩态：圆环弧长即 5 小时窗口的已用占比，文字形如 `Go-38%`；鼠标移入升为长条态，移出回到收缩态。 |
| 悬浮窗拖不动 | 处于固定位置状态，点击图钉按钮（实心即已固定）解除后即可拖动；三种形态都可拖动。 |
| 悬浮窗在顶部拖动时整个界面（窗口）跟着动 | 旧版缺陷：宿主按几何合成窗口拖拽区，悬浮窗移到顶部与窗口拖拽行重叠后不在减除之列。本修复让悬浮窗整体声明 `no-drag`，并在展开、移动、调整大小与数据变化后请求宿主重算拖拽区；升级插件并重载客户端后生效。 |
| 展开后移开鼠标不收起 | 这是有意设计：完整态用于阅读三个计费窗口，只有点「收起」才回到长条态。 |
| 面板太窄／太高，或调整后没变化 | 尺寸被限制在 200×120 与 480×520 之间，且不超过视口；面板右下角的手柄可拖动调整，聚焦手柄后也可用方向键。清除 `opencode-go-live.overlay.size` 可回到默认宽度与自适应高度。 |
| 悬浮窗位置或固定状态不对 | 这些偏好保存在浏览器 `localStorage`（键名 `opencode-go-live.overlay.*`），清除这些键即可恢复默认（右下角、不固定位置、默认尺寸）。形态本身不持久化，重载后总是从收缩态开始。 |
| 悬浮窗显示“API 密钥缺失” | 卡片尚未保存密钥，或当前 profile 使用的是另一个凭据引用；在卡片中重新填写并应用。 |
| 悬浮窗显示“没有 OpenCode Go 订阅” | 上游返回 403，表示该密钥所在账号没有 Go 订阅（Zen 预付余额也不在此面板范围内）。 |
| 悬浮窗显示“查询失败” | 宿主无法访问 `https://opencode.ai/zen/go/v1/usage`，或该端点已随上游调整；模型调用不受影响，可按上方端点说明核对。 |
| 刷新按钮点不动 | 只会在本次请求进行中置灰（tooltip 显示“刷新中…”并转加载动画），拿到结果或 20 秒兜底超时后立刻恢复可点；不存在刷新后的冷却等待。 |
| 点了刷新但数字没变 | 上游用量变化本来就慢，百分比常常保持一致；此时看面板底部的“更新于”时间是否刷新即可确认请求已生效（该时间固定为 24 小时制 `HH:MM:SS`，例如 `更新于 14:30:05`）。 |

`opencode-go-live` 不会自动回退到内置 `opencode-go`。需要回退时，在模型选择器或默认模型设置中显式选择内置路由。

## 开发验证

在插件目录运行 `pnpm run check` 执行 TypeScript 构建与离线测试；发布前运行 `pnpm pack --dry-run` 检查包内容。测试使用固定目录替身与固定用量替身，不访问真实模型 API 或用量端点。目录与调用链路的实现说明见[架构文档](opencode-go-live-dynamic-catalog-design.zh.md)，用量悬浮窗的数据源与路由契约见[用量悬浮窗设计](opencode-go-live-balance-overlay-design.zh.md)。
