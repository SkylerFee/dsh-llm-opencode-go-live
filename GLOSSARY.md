# OpenCode Go Live

本插件的领域语言。它注册一个动态模型路由，把远端目录、协议策略与界面展示串起来。术语只收录本项目自己的概念，不含通用编程词汇。

## 语言

### 目录与来源

**Source catalog**:
Models.dev 上 `opencode-go` 提供方记录，决定哪些模型属于本插件。
_Avoid_: 模型列表、model list、上游

**Snapshot**:
一次成功刷新后原子替换的完整目录记录，含模型、诊断、额度与厂商映射，也是所有界面看到的顺序来源。
_Avoid_: 缓存、cache、数据

**Refresh**:
用来源重建快照的过程。失败时保留上一次成功的快照，不发布半份目录。
_Avoid_: 拉取、同步、更新

**Diagnostic**:
某条来源记录未进入目录的原因，或策略表与来源之间的分歧，随快照发布。
_Avoid_: 警告、日志、错误

### 模型与调用

**Live route**:
本插件唯一拥有的 `opencode-go-live` 路由。内置 `opencode-go` 属于宿主，两者互不覆盖。
_Avoid_: 供应商、provider 路由、渠道

**Policy**:
一个模型受版本控制的调用方式：协议、端点、工具调用能力与兼容字段。
_Avoid_: 配置、规则、设置

**Known model**:
在钉住的 pi-ai 模型表里有策略的模型。其余一律称为 unknown model，走通用 Completions 策略。
_Avoid_: 内置模型、静态模型

**Protocol group**:
同一协议下的模型集合。组内只应出现一个端点；出现分叉说明策略表与来源已经错位，产出 `POLICY_GROUP_MISMATCH`。
_Avoid_: 分组、provider 组

### 展示

**Allowance**:
某模型在某档订阅下的月度等值用量刻度，不是账户余额。
_Avoid_: 余额、额度上限、价格

**Tier**:
三档订阅之一——`go`、`go-plus`、`go-teams`，在代码中即 `LimitPlan`。会话页选择器同一时刻只展示一档。
_Avoid_: 套餐、方案、plan

**Vendor**:
从 `canonical_model_id` 前缀推导出的模型归属，只用于界面分组。
_Avoid_: 厂商名、品牌、org

**Sort mode**:
模型列表的排序方式，把「依据 + 方向」合成单一取值（如 `quota-desc`）。
_Avoid_: 排序、order、排序规则

### 用量

**Usage window**:
OpenCode Go 订阅的计费窗口之一——`rolling`（5 小时）、`weekly`、`monthly`。
_Avoid_: 用量、quota、period

**Balance overlay**:
浮在浏览器帧上的用量控件（`showBalanceOverlay` 控制），有三种形态：收缩态 `ring`、长条态 `brief`、完整态 `full`。
_Avoid_: 悬浮窗、widget、面板
