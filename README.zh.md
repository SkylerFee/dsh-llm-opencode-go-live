# @skylerfee/dsh-llm-opencode-go-live

[English](README.md) | 中文

[![CI](https://github.com/SkylerFee/dsh-llm-opencode-go-live/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/SkylerFee/dsh-llm-opencode-go-live/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE) [![Node: >=22.19](https://img.shields.io/badge/Node-%3E%3D22.19-brightgreen.svg)](https://nodejs.org) [![Release: v0.5.2](https://img.shields.io/badge/release-v0.5.2-orange.svg)](https://github.com/SkylerFee/dsh-llm-opencode-go-live/releases) [![npm downloads](https://img.shields.io/npm/dt/@skylerfee/dsh-llm-opencode-go-live.svg?label=npm%20downloads)](https://www.npmjs.com/package/@skylerfee/dsh-llm-opencode-go-live) [![Listed on dsh-plugin.org](https://dsh-plugin.org/badges/listed.svg)](https://dsh-plugin.org/plugins/skylerfee/dsh-llm-opencode-go-live) [![Awesome DSH Plugin](https://awesome-dsh-plugin.com/badge.svg)](https://awesome-dsh-plugin.com)

DeepSeek Harness 的 OpenCode Go 动态模型目录插件。它从 Models.dev 更新 `opencode-go` 模型列表，注册独立的 `opencode-go-live` 路由，并由插件自己的浏览器入口在 Models 页显示供应商、密钥和动态模型；复用 pi-ai 处理模型请求；内置 `opencode-go` 路由不受影响。模型列表按 Go / Go Plus / Go Teams 三档显示每个模型的月度等值额度，并支持按名称或额度正序/倒序排列。卡片可以按需主动刷新目录，并用瞬态提示给出新增、更新、移除的模型数量。会话页的模型选择器通过宿主官方角标（`badge`）按所选档位显示单个模型的额度，区域受限模型则以警示色角标提示。供应商卡片内的开关可以在帧级悬浮层显示 OpenCode Go 订阅用量。

## 快速开始

**运行环境**：Node.js 22.19 及以上（pi-ai 声明的最低版本）、pnpm，以及 DeepSeek Harness 0.1.7-rc.1 及以上。

**peer 依赖**：`@deepseek-ai/cordis` `~4.0.4 || ~4.0.5-alpha.1 || ~4.1.0 || ~4.2.0-alpha.1 || ~4.3.0`，以及 `@deepseek-ai/dsh-credentials`、`@deepseek-ai/dsh-llm`、`@deepseek-ai/dsh-llm-pi-ai`、`@deepseek-ai/dsh-settings` 的 `>=0.1.7-rc.1`。这四个 harness peer 只声明下限。

宿主用 `semver.satisfies(version, range, { includePrerelease: true })` 判定，预发布与正式版按同一规则比较。四个 harness peer 没有上界，版本通过检查不代表实际接口一定兼容。Cordis 保留上界，因为那边的大版本变动属于协议变更；范围逐条列出宿主实际发布过的版本线（`~4.1.0` 对应 dsh 0.2.2-rc.1 至 0.2.3-alpha.1，`~4.2.0-alpha.1` 对应 0.2.3-alpha.2 至 0.2.3-alpha.4——只写 `~4.2.0` 会把这些预发布漏掉；`~4.3.0` 对应 0.4.0-rc.1）。插件接入的图片输入钩子由这些版本提供。

**开发依赖与宿主同版**：五个 harness 包（含 `@deepseek-ai/cordis`）的 `devDependencies` 钉在当前宿主线上（5 个 0.4.0-rc.1 与 cordis 4.3.0、pi-ai 1.11.0），并由测试守住「四个 harness peer 必须同版」。这不是洁癖：插件手写构造了宿主适配器的内部结构（`ResolvedPiAiProviderProfile`、`PiAiAdapterOptions`），只有当 devDependency 与宿主同版时，`tsc` 才会用宿主真实的类型声明检查这些字面量。版本一旦落后，编译器就看不见宿主新增的必填字段——0.3 新增的 `maxRequestImages`、`imageOffloadCountQuantum`、`requestImageBudgetCount` 就是这么漏掉的：缺失时 `Math.floor(maxRequestImageBytes / undefined / 4)` 得到 `NaN`，图片预算判定静默失效，不报错、不崩溃，只是行为错。升级 devDependency 后，同一处缺失会变成 `TS2741 Property ... is missing`。

**pi-ai**：宿主还需提供 `@earendil-works/pi-ai` `^0.87.1 || ^1.0.0`。DSH 在运行时将该 peer 解析到宿主的 pi-ai，链接源码目录安装时也适用；该范围同时覆盖 0.87.1 线和宿主实际提供的 1.x 构建（1.0.2、1.1.0、1.9.0、1.11.0）。插件保留 pi-ai `1.11.0` 作为开发依赖，与当前宿主线对齐：策略表由 pi-ai 模型目录派生，钉住旧版会让宿主新增的协议被静默降级（1.9.0 新增了 `google-generative-ai`）。

**宿主 API 迁移**：插件用到两个在宿主版本线之间迁过位置的 API，均按能力探测而不是按版本号分支：

| 能力 | 较早的宿主 | 较新的宿主 |
| --- | --- | --- |
| API Key 合法性 | `dsh-llm` 的 `assertUsableApiKey(raw, pkg, ref)`（至 0.2.2-rc.1） | `dsh-credentials` 的 `normalizeApiKey(raw)`（0.2.3-alpha.1 起） |
| 客户端模型目录 | `remote.session.modelCatalog()`（至 0.2.3-alpha.3） | `remote.models.catalog()`（0.2.3-alpha.4 起） |

已发布的宿主不存在「两边都有」或「两边都没有」的情况，因此这两个分支覆盖了整条版本线。

推荐从 npm 安装，使用已安装的 `dsh` CLI 将插件加入 Web profile：

```sh
dsh plugin --profile web add @skylerfee/dsh-llm-opencode-go-live
```

该命令安装 npm 的 `latest` 标签。固定本次发布版本时，在包名后加 `@0.5.2`。从源码运行 DSH 时，可在 DSH 仓库根目录执行 `pnpm dsh plugin --profile web add @skylerfee/dsh-llm-opencode-go-live`。[使用指南](docs/usage.zh.md#从-npm-安装)提供 npm 安装说明，以及开发时的源码目录和 tarball 安装方式。

在 Web 客户端的插件页安装并启用插件：

![在 Web 客户端的插件页安装并启用插件](docs/img/install-plugin.gif)

重启 Web profile 后，打开 **Settings → Models**，在插件提供的 **OpenCode Go (Live)** 卡片点击“编辑”，填写 API Key 并应用，再从模型选择器选择 `opencode-go-live` 下的模型。密钥由 DSH 凭据服务保存，默认引用名为 `OPENCODE_GO_LIVE_API_KEY`，该名称刻意区别于 Models 页为内置 `opencode-go` 派生的 `OPENCODE_GO_API_KEY`，两条路由不会共用同一条凭据记录；bundle 默认将模型目录快照保存在 Harness home 的 `cache/opencode-go-live.json`（默认即 `~/.dsh/cache/opencode-go-live.json`，设置 `$DSH_HOME` 时位于其下）。安装不会切换默认模型。

卡片内的**显示用量悬浮窗**开关控制右下角的用量控件（未配置时默认开启）。它有三种形态：

| 形态 | 进入方式 | 内容 |
| --- | --- | --- |
| **收缩态**（默认） | — | 小圆环胶囊，弧长即 5 小时窗口的已用占比，文字形如 `Go-38%` |
| **长条态** | 鼠标移入 | `Go` + 进度条 + 百分比，并显示展开、固定、刷新、关闭四个按钮 |
| **完整态** | 点「展开」 | 按 5 小时滚动、周、月三个窗口显示用量百分比与重置时间 |

完整态对鼠标移出不响应，只有点「收起」才回到长条态，再移出才收回缩态。

- **提示**：把指针停在图标按钮上约 0.2 秒会显示自绘提示气泡说明其作用。
- **拖动与固定**：三种形态未固定时都可拖动；图钉按钮切换固定（实心=已固定，空心=未固定，默认不固定）。
- **调整大小**：完整态可用右下角手柄（最小 200×120、最大 480×520，以视口为上限），也可用方向键按 16px 步长收放。
- **关闭**：点关闭按钮会把该开关同步关闭。

数据由宿主用同一凭据向 `https://opencode.ai/zen/go/v1/usage` 查询。该端点不出现在 OpenCode 公开文档中，属上游实现约定；密钥只在宿主解析，不会进入浏览器。字段说明与故障排查见[使用指南](docs/usage.zh.md#用量悬浮窗)。

浏览器里的用量悬浮窗。三种形态依次为：**收缩态**（默认，圆环 + `Go-2%`，无按钮）、**长条态**（悬停后，`Go` + 进度条 + 百分比，并显示展开、固定、刷新、关闭四个按钮）、**完整态**（点「展开」后，三个计费窗口 + 更新时间）：

| 收缩态（默认） | 长条态（悬停） | 完整态（点展开） |
| --- | --- | --- |
| ![收缩态：圆环胶囊显示 Go-2%](docs/img/default-ring.png) | ![长条态：Go + 进度条 + 百分比与四个按钮](docs/img/hover-ring.png) | ![完整态：三个计费窗口与更新时间](docs/img/full-card.png) |

以下动图记录的是**旧版**「徽章 ↔ 完整面板」的两态交互，形态与上表不同，仅作历史对照保留：

![用量悬浮窗旧版徽章展开为完整面板](docs/img/usage-view.gif)

插件在 **Settings → Models** 中的卡片——在编辑态填写密钥、目录解析后的动态模型列表，以及会话里模型选择器中自成一组的 live 模型（旁边可选推理等级）：

![在 OpenCode Go (Live) 卡片中保存密钥并在模型选择器中选择 live 模型](docs/img/add-key.gif)

主动刷新模型目录——点模型数量旁的「刷新模型列表」，完成后用瞬态提示给出新增、更新、移除的模型数量：

![在 OpenCode Go (Live) 卡片中点击「刷新模型列表」](docs/img/refresh.png)

模型列表按厂商分组，每个模型显示 Go / Go Plus / Go Teams 三档月度等值额度；免费模型显示 `∞`：

![模型列表按厂商分组并显示三档月度额度](docs/img/model-list.png)

卡片上的**模型选择器额度档位**与**模型列表排序**两个下拉框：前者决定会话页选择器显示哪一档额度，后者决定模型列表按名称或额度、正序或倒序排列。

![卡片上的额度档位与模型列表排序下拉框](docs/img/model-setting.png)

会话页的模型菜单与输入框模型按钮都会带上所选档位的额度——这是宿主官方角标（`badge`）的原生渲染：菜单与选项行里角标在模型名之后，输入框模型按钮里在名称之前。区域受限模型改用警示色角标「区域受限」优先提示。

![会话页模型菜单中每个模型显示所选档位额度](docs/img/model-select.png)

![输入框的模型按钮显示模型名与额度](docs/img/session-model.png)

## 文档

- [使用指南](docs/usage.zh.md)：安装、密钥配置、配置字段与故障排查。
- [架构文档](docs/opencode-go-live-dynamic-catalog-design.zh.md)：组件职责、Mermaid 数据流与时序图、目录刷新和请求行为。
- [用量悬浮窗设计](docs/opencode-go-live-balance-overlay-design.zh.md)：数据源契约、宿主余额路由、展示开关与测试计划。
- [开发与发布流程](docs/development-and-release.zh.md)：新功能与 Bug 修复的 PR、验证、版本标签和 GitHub 预发布。

插件需要 DSH 的 `llm` 与 `credentials` 服务；Web 设置页还使用 `settings` 服务，用量悬浮窗另需浏览器载体 `connection`（缺失时插件照常运行，仅不注册余额路由）。刷新失败（包括目录、额度/属性抓取失败或共享超时预算耗尽）会整次回退、保留上次成功目录与额度，不会只更新一半；首次无目录时供应商可见但没有 live 模型；模型调用缺少凭据时返回 `MISSING_CREDENTIAL`。目录可见不代表 API 调用已获上游授权。

图片输入（`read_image` 工具结果或粘贴的截图）通过宿主的 durable 附件服务解析，与内置路由行为一致；未挂载附件服务时，携带图片的请求以 `UNSUPPORTED_CONTENT` 失败而不是静默丢弃。文件附件从不以原始字节发给任何 provider：请求组装层在所有路由上把文件块投影为确定性句柄文本。声明的输入模态跟随远端目录的 `modalities.input`（text 与 image），未声明图片输入的模型收到纯文本图片占位。

## 验证环境

**仅在 macOS 上验证过。** 插件安装、对 Models.dev 线上目录的刷新、Models 设置卡片以及模型调用都在同一台 macOS 机器上跑通过；Linux 与 Windows 从未实际运行。

CI 在 `ubuntu-latest` 上执行构建与离线测试套件。这只是构建信号，不是运行时验证：测试使用固定目录替身，没有任何自动化运行会访问真实的 OpenCode Go API。

## 许可证

MIT © 2026 SkylerFee，详见 [LICENSE](LICENSE)。
