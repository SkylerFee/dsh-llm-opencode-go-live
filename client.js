/** Web 客户端入口：随插件包加载，在 Models 页添加供应商卡片，并在帧级悬浮层展示 Go 用量。 */
window.__ModuleLoader__.load({
  id: '@skylerfee/dsh-llm-opencode-go-live',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'llm-opencode-go-live'
    const ROUTE = 'opencode-go-live'
    /** 与 src/index.ts 的 BALANCE_ROUTE_PATH 平行定义：client bundle 无法 import 插件源码。 */
    const BALANCE_ROUTE = '/api/opencode-go-live/balance'
    /** 与 src/index.ts 的 REFRESH_ROUTE_PATH 平行定义：主动刷新有副作用，走 POST。 */
    const REFRESH_ROUTE = '/api/opencode-go-live/refresh'
    /** 与 src/index.ts 的 LIMITS_ROUTE_PATH 平行定义：套餐额度只读。 */
    const LIMITS_ROUTE = '/api/opencode-go-live/limits'
    /** 与 src/limits.ts 的 LIMIT_PLANS 平行定义：client bundle 无法 import 插件源码。 */
    const LIMIT_PLANS = ['go', 'go-plus', 'go-teams']
    /** 会话页模型选择器默认展示的档位；与 src/config.ts 的默认值保持一致。 */
    const DEFAULT_LIMIT_PLAN = 'go'
    /** 排序方式；与 src/sort.ts 的 SORT_MODES 平行定义（client bundle 无法 import 插件源码）。 */
    const SORT_MODES = ['name-asc', 'name-desc', 'quota-asc', 'quota-desc']
    /** 未配置时的排序方式：名称正序。 */
    const DEFAULT_SORT_MODE = 'name-asc'
    /** 宿主模型选择器的内联标签插槽；贡献后取代宿主内置的「名称 + 角标」渲染。 */
    const MODEL_LABEL_SLOT = 'conversation.input.model.label'
    /** 瞬态提示的驻留时长；足够读完「新增/更新/移除」三个数字，又不至于挡住界面。 */
    const TOAST_DURATION_MS = 3200
    // 悬浮窗的纯界面偏好（位置、固定、尺寸）留在浏览器本地；是否展示由插件配置决定。
    const OVERLAY_POS_KEY = 'opencode-go-live.overlay.pos'
    const OVERLAY_PINNED_KEY = 'opencode-go-live.overlay.pinned'
    const OVERLAY_SIZE_KEY = 'opencode-go-live.overlay.size'
    /**
     * 悬浮窗的三种形态。状态由指针与按钮驱动，不持久化：
     * - `ring`：默认收缩态，圆环弧长即 5 小时窗口已用占比，无按钮；
     * - `brief`：悬停态，沿用原 chip 的长条形态并补全全部按钮；
     * - `full`：点击展开后的完整卡片，三个计费窗口 + 更新时间 + 调整手柄。
     */
    const OVERLAY_MODE_RING = 'ring'
    const OVERLAY_MODE_BRIEF = 'brief'
    const OVERLAY_MODE_FULL = 'full'
    /**
     * 进度轨底轨色：`label-tertiary` 降到 80% 不透明度。
     * 100% 时浅色 3.71:1，对 4px 细横条与 3px 圆环描边偏重；80% 后浅色 2.72:1、
     * 深色 5.53:1，仍然清晰可辨但不压过彩色进度。
     * 写法与宿主 theme 包一致（`color-mix(in srgb, var(--token) N%, transparent)`），
     * 用 `color-mix` 而不是 rgba 硬编码，才能同时跟随浅色/深色主题。
     */
    const TRACK_COLOR = 'color-mix(in srgb, var(--dsw-alias-label-tertiary) 80%, transparent)'
    /** 圆环几何：viewBox 坐标下的半径与描边宽度，弧长按描边中线计算。 */
    const RING_SIZE = 16
    const RING_STROKE = 3
    const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2
    const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS
    /** 展开面板的尺寸边界：低于最小尺寸内容读不全，高于最大尺寸会盖住整个帧。 */
    const OVERLAY_DEFAULT_WIDTH = 264
    const OVERLAY_MIN_WIDTH = 200
    const OVERLAY_MIN_HEIGHT = 120
    const OVERLAY_MAX_WIDTH = 480
    const OVERLAY_MAX_HEIGHT = 520
    /** 尺寸上限相对视口保留的边距，保证悬浮窗拖到角落时仍有可抓的边。 */
    const OVERLAY_VIEWPORT_MARGIN = 24
    /** 单次键盘调整的步长。 */
    const OVERLAY_RESIZE_STEP = 16
    /**
     * 宿主在 macOS 上用来强制 Electron 重算窗口拖拽区的标记属性
     * （ui-web 的 `window-drag/recall.ts`：只在 app-region 计算值变化时重新收集拖拽矩形）。
     * client bundle 无法 import 宿主模块，这里按值平行定义。
     */
    const WINDOW_DRAG_RECALL_ATTR = 'data-window-drag-recall'
    /** 同一时刻只允许一次重算脉冲，避免连续拖动时每帧重复写属性。 */
    let overlayRecallPending = false
    /** 上游按 key 限流，自动刷新保持低频。 */
    const OVERLAY_REFRESH_MS = 300_000
    /** 「刷新中」状态的最长持续时间：宿主路由正常 10 秒内返回，这里只兜住请求异常挂起。 */
    const REFRESHING_MAX_MS = 20_000
    /** 刷新加载动画：keyframes 名带插件前缀，避免与宿主（CSS Modules 会改写局部名）碰撞。 */
    const SPIN_ANIMATION_NAME = 'opencode-go-live-spin'
    const SPIN_DURATION_MS = 900
    /** 动画规则由插件自带，宿主没有可直接复用的全局 keyframes。 */
    const spinStyleSheet = `@keyframes ${SPIN_ANIMATION_NAME}{to{transform:rotate(360deg)}}`
    /** 拖拽结束后的这段时间内的点击视为拖拽余波，不触发展开。 */
    const DRAG_CLICK_SUPPRESS_MS = 250
    /** 悬停多久才显示按钮提示：既能避免掠过的指针弹出提示，又比原生 title 的约 1 秒快。 */
    const TOOLTIP_DELAY_MS = 220
    /** 区域受限说明的悬停延迟：0.5 秒，短到不必等、长到掠过的指针不会弹出。 */

    const TRAIT_TIP_DELAY_MS = 500
    /** 各模型行挂起中的属性提示定时器，按模型 id 隔离实例。 */
    const traitTipTimers = new Map()
    /**
     * 各提示按钮挂起中的定时器，按提示文案区分实例。
     * 同一悬浮窗同时存在多个提示按钮，用单个全局句柄会互相取消对方的定时器
     * （悬停 A 后移出再悬停 B，A 的提示永远不出现），因此必须按实例隔离。
     */
    const overlayTipTimers = new Map()
    /** 最近一次拖拽移动的时间戳；徽章整块可拖，用它区分拖动与点击。 */
    let overlayDragMovedAt = 0
    const keyFormat = /^[\x21-\x7e]+$/
    const envLine = /^[A-Z][A-Z0-9_]*=[^=]/
    const cardStyle = {
      marginTop: 12, padding: '12px 14px', display: 'grid', gap: 12,
      border: '0.5px solid var(--dsw-alias-border-l4)', borderRadius: 16,
      color: 'var(--dsw-alias-label-primary)',
    }
    const inputStyle = {
      boxSizing: 'border-box', width: '100%', minHeight: 36, padding: '7px 10px',
      border: '0.5px solid var(--dsw-alias-border-l3)', borderRadius: 8,
      background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)',
    }
    const buttonStyle = {
      minHeight: 36, padding: '0 14px', border: 0, borderRadius: 18, cursor: 'pointer',
      background: 'var(--dsw-alias-button-primary-fill)', color: 'var(--dsw-alias-label-primary-foreground)',
    }
    const editStyle = {
      marginLeft: 'auto', minHeight: 28, padding: '0 10px', cursor: 'pointer',
      border: '0.5px solid var(--dsw-alias-border-l3)', borderRadius: 'var(--dsw-radius-sm)',
      background: 'transparent', color: 'var(--dsw-alias-label-primary)', fontSize: 12,
    }
    /** 卡片内「刷新模型列表」按钮：与编辑按钮同构，但不抢占行内剩余空间、不折行。 */
    const refreshStyle = {
      ...editStyle,
      marginLeft: 0,
      whiteSpace: 'nowrap',
    }
    /**
     * 卡片触发的瞬态提示：固定在视口右下角。
     * 用 fixed 而不是行内提示，是为了让「新增/更新/移除」的变化在滚动到模型列表时也可见；
     * `pointerEvents: none` 保证它不挡住卡片与整页操作。
     */
    const toastStyle = {
      position: 'fixed', right: 24, bottom: 24, zIndex: 2147483000,
      maxWidth: 360, padding: '10px 14px', fontSize: 13, lineHeight: 1.5,
      borderRadius: 10, boxShadow: '0 8px 28px rgba(0, 0, 0, 0.22)',
      border: '0.5px solid var(--dsw-alias-border-l3)',
      background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)',
      pointerEvents: 'none', userSelect: 'none',
    }
    const overlayStyle = {
      position: 'relative', boxSizing: 'border-box', padding: '10px 12px',
      display: 'grid', gap: 8, fontSize: 12, userSelect: 'none', touchAction: 'none',
      border: '0.5px solid var(--dsw-alias-border-l3)', borderRadius: 12,
      background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)',
      boxShadow: '0 6px 20px rgba(0, 0, 0, 0.16)', overflow: 'hidden',
    }
    /** 面板内容区：高度固定时只有它滚动，标题行与调整手柄始终留在原处。 */
    const overlayBodyStyle = {
      display: 'grid', gap: 8, alignContent: 'start', minHeight: 0, overflow: 'auto',
    }
    /**
     * 右下角调整手柄：面板大小可变，但被钳制在最小与最大尺寸之间。
     * 它保留 `role="separator"` 与原生 `title` 而不套自绘提示：
     * ① 它不是按钮，套上按钮语义会误导读屏用户；
     * ② `resizeOrigin` 依赖 `currentTarget.offsetParent === 面板` 的几何关系，
     *    多包一层定位外壳会把 offsetParent 变成外壳，量到 16×16 而非面板尺寸。
     */
    const overlayResizeHandleStyle = {
      position: 'absolute', right: 2, bottom: 2, width: 16, height: 16, padding: 0,
      display: 'flex', alignItems: 'flex-end', justifyContent: 'flex-end',
      border: 0, background: 'transparent', color: 'var(--dsw-alias-label-tertiary)',
      cursor: 'nwse-resize', touchAction: 'none',
    }
    const overlayTitleStyle = {
      display: 'flex', alignItems: 'center', gap: 6, cursor: 'grab', touchAction: 'none',
      fontSize: 12, fontWeight: 500,
    }
    const overlayIconButtonStyle = {
      minHeight: 22, minWidth: 22, padding: '0 6px', cursor: 'pointer', fontSize: 11,
      border: '0.5px solid var(--dsw-alias-border-l3)', borderRadius: 6,
      background: 'transparent', color: 'var(--dsw-alias-label-secondary)',
    }
    const chipStyle = {
      padding: '5px 8px 5px 10px',
      display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, userSelect: 'none', touchAction: 'none',
      border: '0.5px solid var(--dsw-alias-border-l3)', borderRadius: 999,
      background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)',
      boxShadow: '0 4px 14px rgba(0, 0, 0, 0.14)',
    }
    /** 长条态主体：纯展示（进度条 + 百分比），不可点击，因此不带 pointer 光标。 */
    const chipMainStyle = {
      display: 'inline-flex', alignItems: 'center', gap: 6, padding: 0,
      background: 'transparent', color: 'inherit', font: 'inherit',
    }
    /**
     * 收缩态（ring）外观：自适应宽度的胶囊，左侧圆环 + 右侧 `Go-32%` 文字。
     * 不固定像素宽度——文字与圆环都能完整显示，数字位数变化时只影响自身宽度。
     */
    const ringChipStyle = {
      padding: '4px 8px 4px 6px',
      display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, userSelect: 'none', touchAction: 'none',
      border: '0.5px solid var(--dsw-alias-border-l3)', borderRadius: 999,
      background: 'var(--dsw-alias-bg-layer-1)', color: 'var(--dsw-alias-label-primary)',
      boxShadow: '0 4px 14px rgba(0, 0, 0, 0.14)', cursor: 'pointer',
    }
    const ringLabelStyle = {
      display: 'inline-flex', alignItems: 'center',
      color: 'var(--dsw-alias-label-secondary)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
    }
    /**
     * 圆环底轨：用 `label-tertiary` 而不是 `bg-layer-3`。
     * 浅色主题下 `bg-layer-1/2/3` 全部解析为同一个 `#fff`，底轨与胶囊背景同色，
     * 圆环只剩进度弧、看不出「圈」。`label-tertiary` 浅色 `#81858c`(3.71:1)、
     * 深色 `#adb2b8`(7.90:1)，两主题都能读出刻度又不压过进度弧。
     */
    const ringTrackStyle = {
      fill: 'none', stroke: TRACK_COLOR, strokeWidth: RING_STROKE,
    }
    const ringValueStyle = {
      fill: 'none', strokeWidth: RING_STROKE, strokeLinecap: 'round',
      transform: 'rotate(-90deg)', transformOrigin: 'center',
      transition: 'stroke-dasharray 240ms ease-out',
    }
    /**
     * 自绘按钮提示的定位壳：贴在按钮下方居中展开。
     * 用 `position: absolute` + `pointer-events: none`，不参与按钮的命中区域，
     * 也不会把悬浮窗的拖拽几何撑大（那会连带影响宿主的窗口拖拽区计算）。
     */
    const tipWrapStyle = { position: 'relative', display: 'inline-flex' }
    const tipBubbleBaseStyle = {
      position: 'absolute', zIndex: 2147483000, pointerEvents: 'none',
      padding: '3px 7px', borderRadius: 6, fontSize: 11, lineHeight: 1.4, whiteSpace: 'nowrap',
      // 用宿主 Tooltip 的专用配色，而不是 bg-layer-3：后者与卡片背景同色，
      // 气泡看起来像"没有背景"、文字直接压在下层内容上。tooltip-bg 是深色实心底，
      // 浅色与深色主题下都与所在面板形成明确反差。
      background: 'var(--dsw-alias-tooltip-bg)', color: 'var(--dsw-alias-tooltip-label)',
      border: '0.5px solid var(--dsw-alias-border-l3)',
      boxShadow: '0 4px 12px rgba(0, 0, 0, 0.18)',
    }
    /** 气泡贴在按钮下方居中；`pointer-events: none` 保证它不参与命中。 */
    const tipPlacementStyle = { top: '100%', left: '50%', transform: 'translateX(-50%)', marginTop: 6 }
    /**
     * 横条进度轨（长条态与完整面板共用）：底轨同样用 `label-tertiary`。
     * 与圆环底轨同一个原因——浅色主题下所有 `bg-layer-N` 都解析为 `#fff`，
     * 底轨与胶囊背景同色，未填充部分等于隐形；`label-tertiary` 在浅色
     * `#81858c`(3.71:1)、深色 `#adb2b8`(7.90:1)，两种主题都能读出「剩余」部分。
     */
    const trackStyle = {
      height: 4, borderRadius: 2, overflow: 'hidden', background: TRACK_COLOR,
    }
    const copy = {
      zh: {
        title: 'OpenCode Go (Live)', key: 'API Key', configured: 'API 密钥已配置',
        missing: 'API 密钥缺失', edit: '编辑', cancel: '取消', save: '应用', saved: 'API 密钥已保存',
        blank: '请输入 API Key', invalid: '请输入有效的 API Key，不要粘贴环境变量赋值行',
        settingsUnavailable: '供应商配置尚不可用', models: '个可用模型', empty: '暂无可用模型',
        refreshModels: '刷新模型列表', refreshModelsBusy: '刷新中…',
        refreshResult: '模型列表已更新：新增 {a} 个，更新 {u} 个，移除 {r} 个',
        refreshUnchanged: '模型列表已是最新', refreshFailed: '刷新失败，已保留上次成功目录',
        limGo: 'Go', limPlus: 'Plus', limTeams: 'Teams', limNone: '—', limMonthly: '/月',
        limHint: '额度是该模型每月的等值用量刻度，不是账户余额；用满即为该档上限。',
        regionLimited: '区域受限',
        regionLimitedHint: '该模型在部分国家或地区不可用；具体范围由提供方决定，插件无法得知。',
        // 悬浮说明里逐条附上其他属性，让一个感叹号承载全部合规信息。
        traitTrainingHint: '用于训练：提供方会把你的请求内容用于训练模型。',
        traitNoZdrHint: '非零保留：提供方会保留请求数据，保留时长因提供方而异。',
        vendorOther: '其他',
        limitPlanLabel: '模型选择器额度档位',
        limitPlanHint: '只用于会话页模型选择器；Models 页的模型列表仍并列显示三档。',
        sortLabel: '模型列表排序',
        sortHint: '只影响本插件的模型顺序，其他供应商不受影响。',
        sortNameAsc: '名称正序',
        sortNameDesc: '名称倒序',
        sortQuotaAsc: '额度正序',
        sortQuotaDesc: '额度倒序',
        showOverlay: '显示用量悬浮窗',
        overlayTitle: 'OpenCode Go 用量', closeOverlay: '关闭用量面板', refresh: '刷新',
        refreshing: '刷新中…',
        restoreOverlay: '展开用量面板',
        pinOverlay: '固定位置', unpinOverlay: '解除固定',
        resizeOverlay: '调整面板大小',
        expandOverlay: '展开用量详情', collapseOverlay: '收起用量详情',
        chipTitle: 'Go', chipPending: '…', chipFailed: '⚠',
        windowRolling: '5 小时', windowWeekly: '本周', windowMonthly: '本月',
        loading: '加载中…', updatedAtPrefix: '更新于',
        hourUnit: '小时', minuteUnit: '分', resetsSuffix: '后重置', resetsSoon: '即将重置',
        errorMissingCredential: 'API 密钥缺失，请先在上方卡片中配置',
        errorAuth: 'API 密钥无效', errorNoSubscription: '没有 OpenCode Go 订阅',
        errorNetwork: '查询失败，请稍后重试', errorUnknown: '接口响应无法解析',
      },
      en: {
        title: 'OpenCode Go (Live)', key: 'API key', configured: 'API key configured',
        missing: 'API key missing', edit: 'Edit', cancel: 'Cancel', save: 'Apply', saved: 'API key saved',
        blank: 'Enter an API key', invalid: 'Enter a valid API key, not an environment assignment',
        settingsUnavailable: 'Provider settings are unavailable', models: 'available models', empty: 'No models are available yet',
        refreshModels: 'Refresh model list', refreshModelsBusy: 'Refreshing…',
        refreshResult: 'Model list updated: {a} added, {u} updated, {r} removed',
        refreshUnchanged: 'The model list is already up to date', refreshFailed: 'Refresh failed; the last successful catalog is kept',
        limGo: 'Go', limPlus: 'Plus', limTeams: 'Teams', limNone: '—', limMonthly: '/mo',
        limHint: 'Allowances are each model\'s monthly equivalent-usage scale, not an account balance; using it up reaches that tier\'s cap.',
        regionLimited: 'Region-limited',
        regionLimitedHint: 'This model is unavailable in some countries or regions. The provider decides the scope; the plugin cannot know it.',
        traitTrainingHint: 'Trains on data: the provider uses your requests to train models.',
        traitNoZdrHint: 'Not ZDR: the provider retains request data; how long varies by provider.',
        vendorOther: 'Other',
        limitPlanLabel: 'Model selector quota tier',
        limitPlanHint: 'Applies to the session model selector only; the Models page list still shows all three tiers.',
        sortLabel: 'Model list order',
        sortHint: 'Applies to this plugin\'s models only; other providers keep their own order.',
        sortNameAsc: 'Name A→Z',
        sortNameDesc: 'Name Z→A',
        sortQuotaAsc: 'Allowance low→high',
        sortQuotaDesc: 'Allowance high→low',
        showOverlay: 'Show usage overlay',
        overlayTitle: 'OpenCode Go usage', closeOverlay: 'Close usage panel', refresh: 'Refresh',
        refreshing: 'Refreshing…',
        restoreOverlay: 'Expand usage panel',
        pinOverlay: 'Pin position', unpinOverlay: 'Unpin position',
        resizeOverlay: 'Resize panel',
        expandOverlay: 'Show usage details', collapseOverlay: 'Hide usage details',
        chipTitle: 'Go', chipPending: '…', chipFailed: '⚠',
        windowRolling: '5-hour', windowWeekly: 'This week', windowMonthly: 'This month',
        loading: 'Loading…', updatedAtPrefix: 'Updated',
        hourUnit: 'h', minuteUnit: 'm', resetsSuffix: ' until reset', resetsSoon: 'Resetting soon',
        errorMissingCredential: 'API key missing; configure it in the card above',
        errorAuth: 'The API key is invalid', errorNoSubscription: 'No OpenCode Go subscription',
        errorNetwork: 'Query failed; try again later', errorUnknown: 'The response could not be parsed',
      },
    }
    /**
     * 会话页模型选择器的内联标签。
     *
     * 宿主把该插槽用在三个位置：trigger（输入框的模型按钮）、menu（根菜单当前值）、
     * option（每个模型行）。契约要求渲染**非交互**内联内容——点击、搜索、焦点与勾选
     * 都仍由宿主负责；这里只重排「角标 + 名称」并补一段额度文本。
     *
     * 渲染规则：
     * - 只有本插件的模型追加额度；其他供应商原样复刻宿主的内置渲染，
     *   包括角标在 trigger 前置、在菜单后置的差异，避免插槽贡献改变别人的样子；
     * - 额度取当前档位，没有该档数据时不渲染，等价于配置故障时回退为纯模型名；
     * - 名称可收缩、额度不收缩：窄窗口下先截断名称而不是切掉金额。
     * @param props - 宿主提供的模型、供应商、位置与本地化函数。
     * @returns 与宿主内置渲染兼容的内联内容。
     */
    function ModelLabel({ provider, model, placement, resolveText, plan, limits, traits, t }) {
      const badge = model.badge === undefined
        ? null
        : h('span', {
          style: { ...BADGE_STYLE, ...(BADGE_TONE_STYLES[model.badge.tone] ?? BADGE_TONE_STYLES.neutral) },
        }, resolveText(model.badge.text))
      // 额度表以模型 id 为键，先取本模型的档位映射再按档位取值。
      const quota = provider.id === ROUTE ? formatPlanLimit(limits === undefined ? undefined : limits[model.id], plan, t) : null
      return h('span', {
        style: {
          display: 'inline-flex', alignItems: 'center', gap: 4,
          maxWidth: '100%', minWidth: 0, whiteSpace: 'nowrap', verticalAlign: 'baseline',
        },
      },
      // trigger 把角标放在名称前；菜单与选项行放在名称后，与宿主一致。
      placement === 'trigger' && badge !== null ? badge : null,
      placement === 'trigger' && badge !== null ? ' ' : null,
      h('span', {
        style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' },
      }, model.name),
      badge !== null && placement !== 'trigger' ? ' ' : null,
      badge !== null && placement !== 'trigger' ? badge : null,
      // 区域受限图标紧跟模型名：它是合规提示，应比额度更靠近名称。
      // 三个位置都显示——图标只有 12px，不会挤占 trigger 的空间。
      h('span', { style: { marginLeft: 4, flex: 'none' } }, h(RegionLimitedMark, { traits, t })),
      quota === null ? null : h('span', {
        style: { flex: 'none', marginLeft: 4, color: 'var(--dsw-alias-label-tertiary)' },
      }, quota))
    }

    /**
     * 三角感叹号图标：只画轮廓与感叹号，颜色由调用方通过 currentColor 决定。
     *
     * 视觉上刻意保持单色细线，与模型名的字重接近，避免在列表里抢注意力。
     * @returns 12px 的 SVG 节点。
     */
    function warningTriangleIcon() {
      return h('svg', {
        width: 12, height: 12, viewBox: '0 0 24 24',
        'aria-hidden': 'true', focusable: 'false',
        style: { display: 'block' },
      },
      h('path', {
        d: 'M12 3.5 2.5 20h19L12 3.5Z',
        fill: 'none', stroke: 'currentColor', strokeWidth: 2,
        strokeLinejoin: 'round',
      }),
      h('path', { d: 'M12 9.5v4.5', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' }),
      h('circle', { cx: 12, cy: 17, r: 1.1, fill: 'currentColor' }))
    }

    /**
     * 区域受限标记的图标：颜色继承所在行的文字色。
     *
     * 刻意不指定颜色：受限只是提示，不该比模型名更抢眼，也要与宿主其它图标
     * 保持同一套主题色。`currentColor` 让 SVG 自动跟随父级文字色。
     * @param props.label - 读屏文案。
     * @returns 内联图标节点。
     */
    function RegionLimitedIcon({ label }) {
      return h('span', {
        'aria-label': label, role: 'img',
        'data-opencode-go-live-trait': 'region-limited',
        style: {
          display: 'inline-flex', alignItems: 'center', flex: 'none',
          // 继承父级颜色：与宿主同套主题色，不自带警示色。
          color: 'inherit',
          // 默认箭头光标：help 光标在某些平台显示为问号，而这里只是提示性图标。
          cursor: 'default',
        },
      }, warningTriangleIcon())
    }

    /**
     * 区域受限标记（仅图标，无提示）。
     *
     * 会话页的模型行由宿主渲染与定位，插件挂的绝对定位气泡会被宿主容器裁剪，
     * 因此那里只出图标；确认方式是把模型选到输入框后在 Models 卡片里看说明。
     * @param props.traits - 该模型的数据属性。
     * @param props.t - 本地化函数。
     * @returns 图标节点；区域不受限或属性缺失时返回 null。
     */
    function RegionLimitedMark({ traits, t }) {
      if (traits === undefined || traits.limitedRegions !== true) return null
      return h(RegionLimitedIcon, { label: t('regionLimited') })
    }



    /**
     * 区域受限标记（图标 + 自绘悬浮说明），用于 Models 卡片的模型列表。
     *
     * 用自绘气泡而不是原生 `title`：原生提示的延迟由平台决定、无法调整，
     * 这里需要稳定的 1 秒；并且卡片列表是插件自己的容器，气泡不会被裁剪。
     *
     * 延迟与出现条件：
     * - 悬停满 `TRAIT_TIP_DELAY_MS` 才出现，掠过的指针不弹提示；
     * - 移出立即隐藏，避免残留；
     * - 提示用 `pointerEvents: none`，不参与命中，也不撑开列表行。
     * @param props.traits - 该模型的数据属性。
     * @param props.t - 本地化函数。
     * @param props.modelId - 模型 id，用于隔离各行的定时器。
     * @returns 图标与提示节点；区域不受限或属性缺失时返回 null。
     */
    function RegionLimitedTipMark({ traits, t, modelId }) {
      // 悬停后记录图标在屏幕上的位置：气泡用 fixed 定位，才能逃出列表的滚动裁剪。
      const [anchor, setAnchor] = React.useState(null)
      // hooks 必须在条件 return 之前调用，保证各次渲染的 hook 数量一致。
      const timerKey = `trait:${modelId}`
      const cancel = () => {
        const timer = traitTipTimers.get(timerKey)
        if (timer === undefined) return
        clearTimeout(timer)
        traitTipTimers.delete(timerKey)
      }
      // 卸载时清掉挂起的定时器，避免组件已消失才触发 setState。
      React.useEffect(() => () => { cancel() }, [])
      if (traits === undefined || traits.limitedRegions !== true) return null
      // 说明按「区域受限 → 训练 → 保留」拼接，只附加确切的属性。
      const lines = [`${t('regionLimited')}：${t('regionLimitedHint')}`]
      if (traits.training === true) lines.push(t('traitTrainingHint'))
      if (traits.zdr === false) lines.push(t('traitNoZdrHint'))
      return h('span', {
        style: { ...tipWrapStyle, marginLeft: 6 },
        onMouseEnter: event => {
          cancel()
          // 读取图标位置；拿不到（测试替身或无布局环境）时退回行内定位。
          const rect = typeof event?.currentTarget?.getBoundingClientRect === 'function'
            ? event.currentTarget.getBoundingClientRect()
            : null
          const measured = rect === null
            ? null
            : { top: rect.bottom + 6, left: rect.left }
          traitTipTimers.set(timerKey, setTimeout(() => setAnchor(measured ?? {}), TRAIT_TIP_DELAY_MS))
        },
        onMouseLeave: () => { cancel(); setAnchor(null) },
      },
      h(RegionLimitedIcon, { label: t('regionLimited') }),
      anchor === null
        ? null
        : h('span', {
          role: 'tooltip',
          'data-opencode-go-live-overlay': 'trait-tooltip',
          style: {
            ...tipBubbleBaseStyle,
            // 多条说明需要换行，基础样式里的 nowrap 会让文字冲出屏幕。
            whiteSpace: 'normal', width: 'max-content', maxWidth: 280,
            // fixed 定位：卡片列表是 overflow:auto 的滚动容器，行内绝对定位会被裁剪。
            ...(anchor.top === undefined
              ? { position: 'absolute', ...tipPlacementStyle }
              : { position: 'fixed', top: anchor.top, left: anchor.left }),
          },
        }, lines.map((line, index) => h('div', { key: index }, line))))
    }

    /**
     * 档位标识到本地化显示名。
     * @param plan - 档位标识。
     * @param t - 本地化函数。
     * @returns 供界面与下拉框使用的显示名。
     */
    function planLabel(plan, t) {
      if (plan === 'go-plus') return t('limPlus')
      if (plan === 'go-teams') return t('limTeams')
      return t('limGo')
    }

    /** 宿主 envelope 的错误码到词典键；未知码回退到通用失败文案。 */
    const errorKeys = {
      MISSING_CREDENTIAL: 'errorMissingCredential',
      AUTH: 'errorAuth',
      NO_SUBSCRIPTION: 'errorNoSubscription',
      NETWORK: 'errorNetwork',
      UNKNOWN: 'errorUnknown',
    }
    const usageWindows = [
      ['rolling', 'windowRolling'],
      ['weekly', 'windowWeekly'],
      ['monthly', 'windowMonthly'],
    ]

    function isRecord(value) {
      return typeof value === 'object' && value !== null && !Array.isArray(value)
    }

    /** 读取布尔界面偏好；存储不可用时按未设置处理（默认不固定、不最小化）。 */
    function readFlag(key) {
      try { return window.localStorage.getItem(key) === '1' } catch { return false }
    }

    /** 写入布尔界面偏好；存储不可用只影响持久性，不影响本次会话。 */
    function writeFlag(key, value) {
      try { window.localStorage.setItem(key, value ? '1' : '0') } catch { /* 忽略不可写存储 */ }
    }

    /**
     * 请求宿主重算窗口拖拽区。
     * 悬浮窗锚点声明 `no-drag` 只是把自己从窗口拖拽几何里减掉；Electron 只在
     * app-region 计算值发生变化时才重新收集拖拽矩形，因此展开、移动、调整大小
     * 之后必须补一次标记脉冲（先写后清即两次计算值变化），否则新几何仍按旧
     * 拖拽行命中，拖动悬浮窗会拖走整个窗口。
     */
    function pulseWindowDragRecall() {
      if (typeof document === 'undefined' || document === null) return
      const root = document.documentElement
      const body = document.body
      if (!root || !body || !root.dataset || root.dataset.platform !== 'darwin') return
      if (overlayRecallPending) return
      overlayRecallPending = true
      body.setAttribute(WINDOW_DRAG_RECALL_ATTR, '')
      const clear = () => {
        overlayRecallPending = false
        body.removeAttribute(WINDOW_DRAG_RECALL_ATTR)
      }
      if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(clear)
      else if (typeof setTimeout === 'function') setTimeout(clear, 0)
      else clear()
    }

    /**
     * 尺寸上限：视口收窄时上限随之下调（拖到角落仍留有可抓的边），但不得低于
     * 最小值，否则钳制区间反转。
     */
    function overlayMaxSize() {
      const viewportWidth = typeof window.innerWidth === 'number' ? window.innerWidth : 0
      const viewportHeight = typeof window.innerHeight === 'number' ? window.innerHeight : 0
      return {
        width: Math.max(OVERLAY_MIN_WIDTH, Math.min(OVERLAY_MAX_WIDTH, (viewportWidth || OVERLAY_MAX_WIDTH) - OVERLAY_VIEWPORT_MARGIN)),
        height: Math.max(OVERLAY_MIN_HEIGHT, Math.min(OVERLAY_MAX_HEIGHT, (viewportHeight || OVERLAY_MAX_HEIGHT) - OVERLAY_VIEWPORT_MARGIN)),
      }
    }

    /** 把任意尺寸收敛到 [最小尺寸, min(最大尺寸, 视口可容纳)]，并取整。 */
    function clampOverlaySize(size) {
      const max = overlayMaxSize()
      return {
        width: Math.round(Math.min(Math.max(OVERLAY_MIN_WIDTH, size.width), max.width)),
        height: Math.round(Math.min(Math.max(OVERLAY_MIN_HEIGHT, size.height), max.height)),
      }
    }

    /** 读取展开尺寸偏好；缺失或非法时返回 null，面板按默认宽度与内容高度自适应。 */
    function readOverlaySize() {
      try {
        const raw = window.localStorage.getItem(OVERLAY_SIZE_KEY)
        if (raw === null) return null
        const parsed = JSON.parse(raw)
        if (!isRecord(parsed) || !Number.isFinite(parsed.width) || !Number.isFinite(parsed.height)) return null
        return clampOverlaySize(parsed)
      } catch { /* 尺寸只是偏好，读取失败回到默认宽度与自适应高度 */ return null }
    }

    /** 写入展开尺寸偏好；存储不可用只影响持久性。 */
    function writeOverlaySize(size) {
      try { window.localStorage.setItem(OVERLAY_SIZE_KEY, JSON.stringify(size)) } catch { /* 忽略不可写存储 */ }
    }

    /** 固定图标：已固定为实心图钉，未固定为空心图钉。 */
    function pinIcon(filled) {
      return h('svg', {
        width: 12, height: 12, viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false',
        style: { display: 'block' },
      },
      h('circle', {
        cx: 12, cy: 9, r: 4.5,
        fill: filled ? 'currentColor' : 'none',
        stroke: 'currentColor', strokeWidth: 1.6,
      }),
      h('path', {
        d: 'M12 13.5V21', fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round',
      }))
    }

    /**
     * 展开／收起图标：方框加斜向箭头。
     * `toward` 为 `full` 时箭头指向外（展开），为 `brief` 时指向内（收起）；
     * 方向靠路径镜像表达，颜色随 currentColor 跟随主题。
     */
    function expandIcon(toward) {
      const inward = toward === OVERLAY_MODE_BRIEF
      return h('svg', {
        width: 12, height: 12, viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false',
        style: { display: 'block' },
      },
      h('rect', {
        x: 3.5, y: 3.5, width: 17, height: 17, rx: 4,
        fill: 'none', stroke: 'currentColor', strokeWidth: 1.6,
      }),
      // 展开：箭头从中心指向右上角；收起：箭头从右上角指向中心。
      h('path', {
        d: inward ? 'M15 9L9 15M13.5 15H9V10.5' : 'M9 15L15 9M10.5 9H15V13.5',
        fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    /**
     * 收缩态圆环：底轨整圆 + 进度弧，弧长即已用占比。
     * 按描边中线计算周长，`stroke-dasharray` 用「已用弧长, 剩余弧长」两段表示；
     * 圆心旋转 -90° 让弧从 12 点起顺时针增长。
     * `percent` 为 null（尚无数据或查询失败）时只画底轨，不画进度弧。
     */
    function ringIcon(percent, color) {
      const used = percent === null ? 0 : Math.min(100, Math.max(0, percent))
      return h('svg', {
        width: RING_SIZE, height: RING_SIZE, viewBox: `0 0 ${RING_SIZE} ${RING_SIZE}`,
        'aria-hidden': 'true', focusable: 'false',
        'data-opencode-go-live-overlay': 'ring',
        style: { display: 'block', flex: 'none' },
      },
      h('circle', {
        cx: RING_SIZE / 2, cy: RING_SIZE / 2, r: RING_RADIUS, style: ringTrackStyle,
      }),
      percent === null
        ? null
        : h('circle', {
          cx: RING_SIZE / 2, cy: RING_SIZE / 2, r: RING_RADIUS,
          style: { ...ringValueStyle, stroke: color },
          // 0 弧长时完全隐藏，避免圆头描边在 0% 处画出一个点。
          'stroke-dasharray': `${(used / 100) * RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`,
          opacity: used === 0 ? 0 : 1,
        }))
    }

    /** 调整大小手柄的矢量标记：右下角两条斜线。 */
    function resizeIcon() {
      return h('svg', {
        width: 12, height: 12, viewBox: '0 0 12 12', 'aria-hidden': 'true', focusable: 'false',
        style: { display: 'block' },
      },
      h('path', {
        d: 'M11 5L5 11M11 9L9 11', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round',
      }))
    }

    /** 刚刚发生过拖拽时忽略随后的点击，避免移动位置被当成点击展开。 */
    function draggedRecently() {
      return Date.now() - overlayDragMovedAt < DRAG_CLICK_SUPPRESS_MS
    }

    /**
     * 归一化组件的 children。
     * 真实 React 的 `createElement(Comp, props, onlyChild)` 会把单个子节点直接放进
     * `props.children`（不是数组），对非数组做展开会抛 `TypeError: children is not iterable`；
     * 而本插件的按钮都只传一个图标或一个字符串，正是这种形态。
     * 测试沙箱的 createElement 用 rest 收集子节点，永远是数组，因此测不出这个差异。
     */
    function tipChildren(children) {
      if (children === undefined || children === null || children === false) return []
      return Array.isArray(children) ? children : [children]
    }

    /** 提示按钮的实例键：文案在同一悬浮窗内唯一，足以区分实例。 */
    function overlayTipKey(tip) {
      return String(tip === null || tip === undefined ? '' : tip)
    }

    /**
     * 带悬浮提示的按钮。
     * 提示用自绘气泡而不是原生 `title`：原生提示延迟约 1 秒且样式不可控，
     * 而这里的按钮要靠图标识别，需要更快、与主题一致、可被测试断言的反馈。
     *
     * 行为要点：
     * - 悬停 `TOOLTIP_DELAY_MS` 后才显示，掠过的指针不会弹出提示；
     * - 指针移出、按下按钮（点击即用，提示已无意义）、或按钮变为禁用时立即隐藏；
     * - 气泡 `pointerEvents: none`，不参与点击命中，也不改变悬浮窗的拖拽几何；
     * - `aria-label` 提供读屏文案，`data-opencode-go-live-overlay` 供测试与视觉定位。
     *
     * **必须通过 `h(TipButton, …)` 渲染，不能当普通函数调用**：
     * 它内部要用 `useState`/`useEffect` 管提示可见性，直接调用会让这些 hook 落进
     * 父组件的 hook 序列；而它的调用点分布在按形态分支的渲染路径里，各形态的
     * hook 数量不同，真实 React 会抛「Rendered more hooks than during the previous render」
     * 并让整个悬浮窗崩溃（v0.2.4 之后的实际故障）。作为独立组件渲染，它的 hook
     * 属于自己，父组件的 hook 序列恒定。
     *
     * 只使用 `useState`/`useEffect`——静态客户端与测试沙箱都只实现这两个 hook。
     */
    function TipButton({ tip, buttonProps, children }) {
      const [visible, setVisible] = React.useState(false)
      const props = buttonProps
      const disabled = props.disabled === true
      // 定时器挂在模块级变量上、以「实例键」区分：同一悬浮窗里有多个提示按钮，
      // 用单个全局句柄会让悬停 A 后移出、再悬停 B 时清掉 A 的定时器，
      // A 的提示就永远不出现。这里按实例隔离，互不干扰。
      const timerKey = overlayTipKey(tip)
      const cancel = () => {
        const timer = overlayTipTimers.get(timerKey)
        if (timer === undefined) return
        clearTimeout(timer)
        overlayTipTimers.delete(timerKey)
      }
      // 卸载时清掉本实例挂起的定时器，避免组件已消失才触发 setState。
      React.useEffect(() => () => { cancel() }, [])
      return h('span', { style: tipWrapStyle },
        h('button', {
          ...props,
          'aria-label': props['aria-label'] ?? tip,
          onMouseEnter: event => {
            if (props.onMouseEnter) props.onMouseEnter(event)
            if (disabled || !tip) return
            cancel()
            overlayTipTimers.set(timerKey, setTimeout(() => setVisible(true), TOOLTIP_DELAY_MS))
          },
          onMouseLeave: event => {
            if (props.onMouseLeave) props.onMouseLeave(event)
            cancel()
            setVisible(false)
          },
          // 按下即收起：提示的作用是说明按钮，操作已经开始就不该继续挡视线。
          onPointerDown: event => {
            cancel()
            setVisible(false)
            if (props.onPointerDown) props.onPointerDown(event)
          },
        }, ...tipChildren(children)),
        visible && tip ? h('span', {
          'data-opencode-go-live-overlay': 'tooltip', 'data-tip': tip, role: 'tooltip',
          style: { ...tipBubbleBaseStyle, ...tipPlacementStyle },
        }, tip) : null)
    }

    /**
     * 加载动画图标：一段高亮圆弧压在同色淡圆上，整体旋转即读作「加载中」。
     * 旋转动画由调用方通过 style 传入，便于在减少动态效果时退化为静态圆弧。
     */
    function spinnerIcon(spinStyle) {
      return h('svg', {
        width: 12, height: 12, viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false',
        'data-opencode-go-live-overlay': 'spinner',
        style: { display: 'block', transformOrigin: 'center', ...spinStyle },
      },
      h('circle', { cx: 12, cy: 12, r: 8, fill: 'none', stroke: 'currentColor', strokeWidth: 2, opacity: 0.25 }),
      h('path', {
        d: 'M20 12a8 8 0 0 0-8-8', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round',
      }))
    }

    /** 是否开启了「减少动态效果」：开启时不旋转，只保留静态圆弧与文案。 */
    function prefersReducedMotion() {
      try {
        return typeof window.matchMedia === 'function'
          && window.matchMedia('(prefers-reduced-motion: reduce)').matches === true
      } catch {
        return false
      }
    }

    /** 校验宿主 envelope；结构不符时按不可解析处理。 */
    function isUsageEnvelope(value) {
      if (!isRecord(value)) return false
      if (value.ok === true) return isRecord(value.usage)
      if (value.ok === false) return typeof value.code === 'string'
      return false
    }

    /** 查询宿主余额路由；任何失败都收敛为 envelope，不抛出。 */
    async function queryBalance(signal) {
      try {
        const response = await fetch(BALANCE_ROUTE, { signal, headers: { accept: 'application/json' } })
        if (!response.ok) return { ok: false, code: 'NETWORK', message: '' }
        const value = await response.json()
        return isUsageEnvelope(value) ? value : { ok: false, code: 'UNKNOWN', message: '' }
      } catch {
        return { ok: false, code: 'NETWORK', message: '' }
      }
    }

    /** 校验主动刷新响应包；结构不符时按不可解析处理，避免把异常结构渲染成数字。 */
    function isRefreshEnvelope(value) {
      if (!isRecord(value)) return false
      if (value.ok === true) {
        return Array.isArray(value.added) && Array.isArray(value.removed) && Array.isArray(value.updated)
          && typeof value.total === 'number'
      }
      if (value.ok === false) return typeof value.code === 'string'
      return false
    }

    /** 校验额度响应包；结构不符按"没有额度"处理，界面显示横杠而不是报错。 */
    function isLimitsEnvelope(value) {
      return isRecord(value) && value.ok === true && isRecord(value.limits) && Array.isArray(value.plans)
        // traits 是可选的：旧宿主不返回它时按"没有属性"处理，不影响额度显示。
        && (value.traits === undefined || isRecord(value.traits))
    }

    /**
     * 读取宿主缓存里的套餐额度。
     *
     * 额度是纯展示信息：任何失败都返回 null，调用方按"没有额度"渲染横杠，
     * 不影响模型列表本身。
     * @param signal - 可选的中止信号。
     * @returns 额度响应包，或 null。
     */
    async function queryLimits(signal) {
      try {
        const response = await fetch(LIMITS_ROUTE, { signal, headers: { accept: 'application/json' } })
        if (!response.ok) return null
        const value = await response.json()
        return isLimitsEnvelope(value) ? value : null
      } catch {
        return null
      }
    }

    /**
     * 按厂商把模型分组。
     *
     * 分组只影响展示：模型成员与顺序的权威仍是远端目录，这里仅按厂商聚拢，
     * 组内保持目录原有顺序；缺少归属的模型统一归入「其他」并排在最后，
     * 避免它们散落在各厂商之间。
     * @param models - 目录里的模型，按原顺序。
     * @param vendors - 模型 id 到厂商标识的映射。
     * @param otherLabel - 「其他」分组的显示名。
     * @returns 分组数组，每组含厂商键、显示名与模型列表。
     */
    function groupByVendor(models, vendors, otherLabel) {
      const groups = new Map()
      const other = { key: '__other__', label: otherLabel, models: [] }
      for (const model of models) {
        const vendor = vendors[model.id]
        if (vendor === undefined) { other.models.push(model); continue }
        const existing = groups.get(vendor)
        if (existing === undefined) groups.set(vendor, { key: vendor, label: vendorLabel(vendor), models: [model] })
        else existing.models.push(model)
      }
      const ordered = [...groups.values()].sort((a, b) =>
        b.models.length - a.models.length || a.label.localeCompare(b.label, 'en'))
      if (other.models.length > 0) ordered.push(other)
      return ordered
    }

    /** 厂商标识到显示名；未收录代号首字母大写，保持与后端一致。 */
    function vendorLabel(vendor) {
      const known = { alibaba: 'Alibaba', anthropic: 'Anthropic', deepseek: 'DeepSeek', google: 'Google',
        meituan: 'Meituan', meta: 'Meta', minimax: 'MiniMax', moonshotai: 'Moonshot', openai: 'OpenAI',
        reflection: 'Reflection', stepfun: 'StepFun', tencent: 'Tencent', xai: 'xAI', xiaomi: 'Xiaomi',
        zhipuai: 'Z.ai' }
      const label = known[vendor]
      if (label !== undefined) return label
      return vendor.charAt(0).toUpperCase() + vendor.slice(1)
    }

    /** 宿主 Tag 四个语调配色的复刻：插件不能 import 宿主 CSS Module。 */
    const BADGE_TONE_STYLES = {
      neutral: {
        background: 'var(--dsw-alias-bg-module-platform)',
        color: 'var(--dsw-alias-label-secondary)',
      },
      info: {
        background: 'color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, transparent)',
        color: 'var(--dsw-alias-state-business-primary)',
      },
      success: {
        background: 'color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, transparent)',
        color: 'var(--dsw-alias-state-success-primary)',
      },
      warning: {
        background: 'color-mix(in srgb, var(--dsw-alias-state-warn-primary) 12%, transparent)',
        color: 'var(--dsw-alias-state-warn-primary)',
      },
    }
    /** 宿主角标胶囊的基础几何：与宿主 Tag 一致，保证非本插件的模型看起来没变。 */
    const BADGE_STYLE = {
      display: 'inline-flex', alignItems: 'center', borderRadius: 999,
      padding: '1px 8px', fontSize: 11, lineHeight: '17px', fontWeight: 500,
      whiteSpace: 'nowrap', flex: 'none',
    }

    /**
     * 把一个模型的额度渲染成「Go $15 · Plus $60 · Teams $20」。
     *
     * 每档独立降级：值为数字显示美元，为 null 表示不计量（免费模型）显示 ∞，
     * 缺失显示横杠——这正好对应上游"该档未提供"的语义。
     * @param limits - 该模型的额度映射。
     * @param plans - 服务端给定的档位顺序。
     * @param labels - 档位显示名。
     * @param t - 本地化函数。
     * @returns 供界面直接渲染的文本。
     */
    function formatLimits(limits, plans, labels, t) {
      return plans.map(plan => {
        const value = limits?.[plan]
        const amount = value === null ? '∞'
          : typeof value === 'number' ? `$${value}${t('limMonthly')}`
            : t('limNone')
        return `${labels[plan] ?? plan} ${amount}`
      }).join(' · ')
    }

    /**
     * 把单档额度渲染成「$60/月」，或在缺档时返回 null。
     *
     * 与三档版本的降级语义一致：数字显示美元、`null`（免费模型）显示 ∞、
     * 该档缺失则不渲染，让界面回退为纯模型名。
     * @param limits - 该模型的额度映射。
     * @param plan - 当前选中的档位。
     * @param t - 本地化函数。
     * @returns 供内联渲染的额度文本；该档没有数据时为 null。
     */
    function formatPlanLimit(limits, plan, t) {
      const value = limits?.[plan]
      if (value === null) return '∞'
      if (typeof value === 'number') return `$${value}${t('limMonthly')}`
      return null
    }

    /**
     * 读取会话页模型选择器的档位设置。
     *
     * 与展示开关同一来源、同一降级姿态：读不到或值不合法时回到默认档，
     * 不把配置故障放大成「供应商消失」。
     * @param ctx - 客户端上下文。
     * @returns 当前生效的档位。
     */
    async function readLimitPlan(ctx) {
      try {
        const settings = await ctx.remote.settings.describe()
        if (!settings.ok) return DEFAULT_LIMIT_PLAN
        const namespace = settings.value.namespaces.find(item => item.ns === NS)
        const value = namespace && namespace.value ? namespace.value.limitPlan : undefined
        return LIMIT_PLANS.includes(value) ? value : DEFAULT_LIMIT_PLAN
      } catch {
        return DEFAULT_LIMIT_PLAN
      }
    }

    /**
     * 写入会话页模型选择器的档位。
     *
     * 与悬浮窗开关共用同一 namespace 与 revision 读取方式：两个入口都不会
     * 把对方的写标记为过期。
     * @param ctx - 客户端上下文。
     * @param next - 目标档位。
     * @returns 成功时 undefined；失败时返回宿主诊断消息。
     */
    async function writeLimitPlan(ctx, next) {
      const settings = await ctx.remote.settings.describe()
      const namespace = settings.ok ? settings.value.namespaces.find(item => item.ns === NS) : undefined
      const revision = namespace && typeof namespace.revision === 'number' ? namespace.revision : undefined
      const result = await ctx.remote.settings.mutate(NS, [
        { op: 'set', path: ['limitPlan'], value: next },
      ], revision)
      return result.ok ? undefined : result.error.message
    }

    /**
     * 请求宿主主动刷新模型目录。
     *
     * 与余额查询一样按信封收敛：网络故障、宿主未注册该路由（旧宿主）或响应结构异常
     * 都返回 `ok: false`，由卡片显示统一失败文案；不抛出，避免打断卡片其余交互。
     * @param signal - 可选的中止信号。
     * @returns 刷新结果信封：成功含新增/更新/移除的模型 id。
     */
    async function requestCatalogRefresh(signal) {
      try {
        const response = await fetch(REFRESH_ROUTE, {
          method: 'POST', signal, headers: { accept: 'application/json' },
        })
        if (!response.ok) return { ok: false, code: 'NETWORK', message: '' }
        const value = await response.json()
        return isRefreshEnvelope(value) ? value : { ok: false, code: 'UNKNOWN', message: '' }
      } catch {
        return { ok: false, code: 'NETWORK', message: '' }
      }
    }


    /**
     * 额度与档位的共享数据源。
     *
     * 两者都是全局展示数据，但模型选择器会给**每个模型行**挂一个标签组件：宿主在
     * 菜单关闭时卸载整个子树，一次打开会重新挂载全部行。若把状态留在各组件里，
     * 一次打开就是「每个行各发一次请求 + 首帧无额度」——界面先闪一次默认列表，
     * 一次读还被放大成几十次读。
     *
     * 因此把状态提到模块级：
     * - **single-flight**：并发读取复用同一个 Promise，菜单反复开合只发一次；
     * - **订阅**：数据到达后一次通知替代每行各自 setState；
     * - **无空首帧**：数据已在模块里，重开菜单时首个渲染帧就带额度。
     *
     * 读取失败保留上一次成功的数据：额度是纯展示增强，不该被一次抖动清空。
     */
    const limitsStore = (() => {
      /** 额度快照；null 表示从未成功读过。 */
      let quota = null
      /** 当前档位；null 表示从未成功读过。 */
      let plan = null
      /** 进行中的读取；并发调用复用它。 */
      let inFlight = null
      const listeners = new Set()

      /** 通知所有订阅者。 */
      function notify() {
        for (const listener of listeners) listener()
      }

      /**
       * 读取一份新数据；并发调用复用同一次请求。
       * @param ctx - 客户端上下文。
       * @returns 读取完成时兑现。
       */
      function refresh(ctx) {
        if (inFlight !== null) return inFlight
        inFlight = (async () => {
          try {
            const [nextQuota, nextPlan] = await Promise.all([queryLimits(), readLimitPlan(ctx)])
            // 失败时保留上一次成功的数据，避免额度因为一次网络抖动整块消失。
            if (nextQuota !== null) quota = nextQuota
            plan = nextPlan
            notify()
          } finally {
            inFlight = null
          }
        })()
        return inFlight
      }

      return {
        /**
         * 读取当前快照。
         * @returns 额度与档位；`quota` 为 null 表示尚未加载。
         */
        get: () => ({ quota, plan }),
        /**
         * 订阅数据变化。
         * @param listener - 数据更新时调用。
         * @returns 取消订阅。
         */
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        /**
         * 触发一次读取；并发调用合并为一次。
         * @param ctx - 客户端上下文。
         * @returns 读取完成时兑现。
         */
        refresh,
      }
    })()

    /**
     * 模型行标签读取额度与档位的 hook。
     *
     * 直接读模块级 store：数据已在内存时**首个渲染帧**就带额度，不会再闪一次
     * 默认列表；仅在没有数据时触发一次共享读取。
     * @param ctx - 客户端上下文。
     * @returns 当期额度与档位快照。
     */
    function useLimits(ctx) {
      const [snapshot, setSnapshot] = React.useState(limitsStore.get)
      React.useEffect(() => {
        const unsubscribe = limitsStore.subscribe(() => setSnapshot(limitsStore.get()))
        // 首次挂载（尚无数据）才读；已有数据时直接复用，重开菜单不再请求。
        if (limitsStore.get().quota === null) void limitsStore.refresh(ctx)
        return unsubscribe
      }, [])
      return snapshot
    }

    /**
     * 把排序方式翻译成本地化标签。
     * @param mode - 排序方式标识。
     * @param t - 本地化函数。
     * @returns 下拉框里显示的文字。
     */
    function sortLabel(mode, t) {
      if (mode === 'name-desc') return t('sortNameDesc')
      if (mode === 'quota-asc') return t('sortQuotaAsc')
      if (mode === 'quota-desc') return t('sortQuotaDesc')
      return t('sortNameAsc')
    }

    /**
     * 读取模型列表排序方式。
     *
     * 排序最终在宿主侧完成（快照顺序即界面顺序），这里读它只为了把下拉框的当前值
     * 显示正确；读不到时回退到默认值。
     * @param ctx - 客户端上下文。
     * @returns 当前生效的排序方式。
     */
    async function readSortMode(ctx) {
      try {
        const settings = await ctx.remote.settings.describe()
        if (!settings.ok) return DEFAULT_SORT_MODE
        const namespace = settings.value.namespaces.find(item => item.ns === NS)
        const value = namespace && namespace.value ? namespace.value.sort : undefined
        return SORT_MODES.includes(value) ? value : DEFAULT_SORT_MODE
      } catch {
        return DEFAULT_SORT_MODE
      }
    }

    /**
     * 写入模型列表排序方式。
     *
     * 与档位共用同一 namespace 与 revision 读取方式，两个下拉框不会把对方的写
     * 标记为过期（settings-conflict）。
     * @param ctx - 客户端上下文。
     * @param next - 目标排序方式。
     * @returns 成功时 undefined；失败时返回宿主诊断消息。
     */
    async function writeSortMode(ctx, next) {
      const settings = await ctx.remote.settings.describe()
      const namespace = settings.ok ? settings.value.namespaces.find(item => item.ns === NS) : undefined
      const revision = namespace && typeof namespace.revision === 'number' ? namespace.revision : undefined
      const result = await ctx.remote.settings.mutate(NS, [
        { op: 'set', path: ['sort'], value: next },
      ], revision)
      return result.ok ? undefined : result.error.message
    }

    /** 读取展示开关；读不到时按默认展示，避免把配置故障放大成界面消失。 */
    async function readOverlayEnabled(ctx) {
      try {
        const settings = await ctx.remote.settings.describe()
        if (!settings.ok) return true
        const namespace = settings.value.namespaces.find(item => item.ns === NS)
        const value = namespace && namespace.value ? namespace.value.showBalanceOverlay : undefined
        return typeof value === 'boolean' ? value : true
      } catch {
        return true
      }
    }

    /**
     * 写入展示开关。
     * 卡片开关与悬浮窗关闭共用这一入口；写入前重新读取 revision，
     * 避免两个入口把对方的写标记为过期（settings-conflict）。
     * @returns 成功时 undefined；失败时返回宿主诊断消息。
     */
    async function writeOverlayEnabled(ctx, next) {
      const settings = await ctx.remote.settings.describe()
      const namespace = settings.ok ? settings.value.namespaces.find(item => item.ns === NS) : undefined
      const revision = namespace && typeof namespace.revision === 'number' ? namespace.revision : undefined
      const result = await ctx.remote.settings.mutate(NS, [
        { op: 'set', path: ['showBalanceOverlay'], value: next },
      ], revision)
      return result.ok ? undefined : result.error.message
    }

    /** 进度条配色：超限红、接近上限琥珀、其余成功色。 */
    function barColor(window) {
      if (window.status === 'rate-limited') return 'var(--dsw-alias-state-error-primary)'
      if (window.percent >= 80) return 'var(--dsw-static-amber-500)'
      return 'var(--dsw-alias-state-success-primary)'
    }

    /** 重置倒计时；无法解析时间时返回 null，由调用方隐藏该行。 */
    function resetLabel(window, t) {
      const target = typeof window.resetsAt === 'string' ? Date.parse(window.resetsAt) : Number.NaN
      if (!Number.isFinite(target)) return null
      const minutes = Math.max(0, Math.round((target - Date.now()) / 60_000))
      if (minutes >= 60) return `${Math.round(minutes / 60)}${t('hourUnit')}${t('resetsSuffix')}`
      if (minutes >= 1) return `${minutes}${t('minuteUnit')}${t('resetsSuffix')}`
      return t('resetsSoon')
    }

    /**
     * 数据时间戳的展示格式：固定 24 小时制、时分秒各两位。
     * 不能直接用 `toLocaleTimeString()`——它的默认小时制跟随区域，en-US 等区域会输出
     * 「2:30:05 PM」；显式 `hourCycle: 'h23'` 才能与界面语言无关地保持 24 小时制。
     * 时间戳不可解析时返回 null，由调用方隐藏该行（而不是渲染 "Invalid Date"）。
     */
    function formatClock(iso) {
      const at = new Date(iso)
      if (Number.isNaN(at.getTime())) return null
      return at.toLocaleTimeString(undefined, {
        hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: '2-digit',
      })
    }

    /**
     * 选取当前宿主可用的目录读取器。
     *
     * 目录归属在宿主 0.2.3-alpha.4 从 `session.modelCatalog()` 迁到 `models.catalog()`，
     * 且两边不同时存在。按方法是否存在逐个探测，而不是「有 remote.models 就一定用
     * 它」——命名空间挂载了但方法缺失（版本错配、访问策略裁剪）时，那样会直接抛错。
     * 两个都没有时返回 null，由调用方给出一条明确的错误文案。
     */
    function pickCatalogReader(ctx) {
      const models = typeof ctx.get === 'function' ? ctx.get('remote.models') : undefined
      if (typeof models?.catalog === 'function') return () => models.catalog()
      const session = ctx.remote.session
      if (typeof session?.modelCatalog === 'function') return () => session.modelCatalog()
      return null
    }

    /** 从宿主读取凭据引用、密钥状态、当前模型目录与展示开关。 */
    function readProvider(ctx, t) {
      const readCatalog = pickCatalogReader(ctx)
      const catalogRequest = readCatalog === null
        ? Promise.resolve({
            ok: false,
            error: { code: 'NO_CATALOG', message: 'host exposes neither remote.models.catalog nor remote.session.modelCatalog' },
          })
        : readCatalog()
      return Promise.all([ctx.remote.settings.describe(), catalogRequest]).then(async ([settings, catalog]) => {
        const namespace = settings.ok ? settings.value.namespaces.find(item => item.ns === NS) : undefined
        const ref = namespace && typeof namespace.value?.apiKeyEnv === 'string'
          ? namespace.value.apiKeyEnv : null
        const credential = ref === null ? undefined : await ctx.remote.credentials.describe([ref])
        const group = catalog.ok ? catalog.value.groups.find(item => item.id === ROUTE) : undefined
        const failure = catalog.ok ? catalog.value.failures.find(item => item.id === ROUTE) : undefined
        const overlayValue = namespace && namespace.value ? namespace.value.showBalanceOverlay : undefined
        const planValue = namespace && namespace.value ? namespace.value.limitPlan : undefined
        const sortValue = namespace && namespace.value ? namespace.value.sort : undefined
        return {
          ref,
          configured: credential?.ok ? credential.value[ref]?.configured === true : false,
          writable: credential?.ok ? credential.value[ref]?.writable !== false : false,
          models: group?.models ?? [],
          overlayEnabled: typeof overlayValue === 'boolean' ? overlayValue : true,
          limitPlan: LIMIT_PLANS.includes(planValue) ? planValue : DEFAULT_LIMIT_PLAN,
          sortMode: SORT_MODES.includes(sortValue) ? sortValue : DEFAULT_SORT_MODE,
          error: !settings.ok ? settings.error.message
            : ref === null ? t('settingsUnavailable')
              : credential && !credential.ok ? credential.error.message
                : !catalog.ok ? catalog.error.message : failure?.message ?? null,
        }
      })
    }

    return {
      inject: ['slots', 'locale', 'remote', 'remote.credentials', 'remote.session', 'remote.settings'],
      /** 注册仅由本插件持有的 Models 卡片、用量悬浮窗与双语文案。 */
      apply(ctx) {
        ctx.effect(() => ctx.locale.register('opencodeGoLive', copy))
        // 插件加载即预取一次：额度是只读的宿主快照，不访问上游。这样用户第一次
        // 打开模型菜单时数据已在内存，不会先渲染一遍默认列表再刷新。
        void limitsStore.refresh(ctx)
        // 目录刷新会重建快照并换掉额度，必须跟着拓扑通知重取。
        ctx.effect(() => ctx.remote.$on('llm/adapters-updated', () => { void limitsStore.refresh(ctx) }))
        // 档位是配置项：写入后立刻重取，模型选择器与卡片同时跟随，无需等下次刷新。
        ctx.effect(() => ctx.remote.$on('settings/document-updated', (ns) => {
          if (ns === NS) void limitsStore.refresh(ctx)
        }))


        /** 在卡片挂载期间读取目录；密钥始终只写入凭据服务。 */
        function LiveProviderCard({ t }) {
          const [view, setView] = React.useState({
            ref: null, configured: false, writable: false, models: [],
            overlayEnabled: true, limitPlan: DEFAULT_LIMIT_PLAN, sortMode: DEFAULT_SORT_MODE, error: null,
          })
          const [draft, setDraft] = React.useState('')
          const [editing, setEditing] = React.useState(false)
          const [saving, setSaving] = React.useState(false)
          const [savingOverlay, setSavingOverlay] = React.useState(false)
          const [savingPlan, setSavingPlan] = React.useState(false)
          const [savingSort, setSavingSort] = React.useState(false)
          const [notice, setNotice] = React.useState('')
          const [revision, setRevision] = React.useState(0)
          /** 主动刷新进行中：按钮置灰，避免连点叠加请求（运行时本身也会合并请求）。 */
          const [refreshingModels, setRefreshingModels] = React.useState(false)
          /** 瞬态提示（toast）：{ text, tone }，显示后自动消失。 */
          const [toast, setToast] = React.useState(null)
          /** 套餐额度与厂商归属：{ plans, limits, vendors }；为 null 时模型行显示横杠、不分组。 */
          const { quota } = useLimits(ctx)

          React.useEffect(() => {
            let active = true
            let generation = 0
            /** 后到的响应不得覆盖新的配置或目录。 */
            async function refresh() {
              const current = ++generation
              try {
                const next = await readProvider(ctx, t)
                if (active && current === generation) setView(next)
              } catch (error) {
                if (active && current === generation) setView(previous => ({ ...previous, error: String(error) }))
              }
            }
            void refresh()
            // 额度与目录并行读取：额度读失败只影响那一列，不阻塞模型列表。
            void limitsStore.refresh(ctx)
            const disposers = [
              ctx.remote.$on('settings/document-updated', (ns) => { if (ns === NS) void refresh() }),
              ctx.remote.$on('credentials/reference-updated', () => { void refresh() }),
              ctx.remote.$on('llm/adapters-updated', () => { void refresh() }),
            ]
            return () => { active = false; generation++; for (const dispose of disposers) dispose() }
          }, [revision])

          /** 凭据引用变化时丢弃草稿与编辑态，避免把旧引用的密钥写进新引用。 */
          React.useEffect(() => { setEditing(false); setDraft('') }, [view.ref])

          /** 瞬态提示到时自动消失；新提示到来时重置计时，避免前一条把后一条提前关掉。 */
          React.useEffect(() => {
            if (toast === null) return undefined
            const timer = setTimeout(() => { setToast(null) }, TOAST_DURATION_MS)
            return () => { clearTimeout(timer) }
          }, [toast])

          /** 保存当前引用的密钥并重新读取状态，不回显密钥值。 */
          async function save(event) {
            event.preventDefault()
            const value = draft.trim()
            if (value.length === 0) { setNotice(t('blank')); return }
            if (!keyFormat.test(value) || envLine.test(value) || /^(['"`]).*\1$/.test(value)) {
              setNotice(t('invalid'))
              return
            }
            if (view.ref === null || !view.writable) return
            setSaving(true)
            setNotice('')
            try {
              const result = await ctx.remote.credentials.set(view.ref, value)
              if (!result.ok) { setNotice(result.error.message); return }
              setDraft('')
              setEditing(false)
              setNotice(t('saved'))
              setRevision(previous => previous + 1)
            } catch (error) {
              setNotice(String(error))
            } finally {
              setSaving(false)
            }
          }

          /** 切换展示开关：乐观更新，冲突或拒绝时回滚并显示宿主诊断。 */
          async function toggleOverlay(event) {
            const next = event.target.checked
            if (savingOverlay) return
            setView(previous => ({ ...previous, overlayEnabled: next }))
            setSavingOverlay(true)
            setNotice('')
            try {
              const message = await writeOverlayEnabled(ctx, next)
              if (message !== undefined) {
                setView(previous => ({ ...previous, overlayEnabled: !next }))
                setNotice(message)
                return
              }
              setRevision(previous => previous + 1)
            } catch (error) {
              setView(previous => ({ ...previous, overlayEnabled: !next }))
              setNotice(String(error))
            } finally {
              setSavingOverlay(false)
            }
          }

          /**
           * 切换会话页模型选择器展示的额度档位。
           *
           * 与展示开关同构：乐观更新，写失败回滚并显示宿主诊断；写入成功后自增
           * revision，让模型选择器通过 settings/document-updated 同步到新档位。
           * @param event - 档位选择控件的 change 事件。
           */
          async function changeLimitPlan(event) {
            const next = event.target.value
            if (savingPlan || !LIMIT_PLANS.includes(next) || next === view.limitPlan) return
            const previous = view.limitPlan
            setView(current => ({ ...current, limitPlan: next }))
            setSavingPlan(true)
            setNotice('')
            try {
              const message = await writeLimitPlan(ctx, next)
              if (message !== undefined) {
                setView(current => ({ ...current, limitPlan: previous }))
                setNotice(message)
                return
              }
              setRevision(value => value + 1)
            } catch (error) {
              setView(current => ({ ...current, limitPlan: previous }))
              setNotice(String(error))
            } finally {
              setSavingPlan(false)
            }
          }

          /**
           * 切换模型列表排序方式。
           *
           * 与档位同构：乐观更新，写失败回滚并显示宿主诊断。排序本身在宿主侧的
           * 目录快照上完成，因此这里写成功后请求一次主动刷新，让新顺序立刻可见。
           * @param event - 排序控件的 change 事件。
           */
          async function changeSortMode(event) {
            const next = event.target.value
            if (savingSort || !SORT_MODES.includes(next) || next === view.sortMode) return
            const previous = view.sortMode
            setView(current => ({ ...current, sortMode: next }))
            setSavingSort(true)
            setNotice('')
            try {
              const message = await writeSortMode(ctx, next)
              if (message !== undefined) {
                setView(current => ({ ...current, sortMode: previous }))
                setNotice(message)
                return
              }
              // 排序在快照产出时完成，改动要等下一轮刷新才生效，因此这里主动触发一次。
              await requestCatalogRefresh()
              setRevision(value => value + 1)
            } catch (error) {
              setView(current => ({ ...current, sortMode: previous }))
              setNotice(String(error))
            } finally {
              setSavingSort(false)
            }
          }

          /**
           * 主动刷新模型目录，并用瞬态提示回报变化。
           *
           * 刷新由宿主运行时完成（与定时刷新共用同一请求），成功后宿主会发布
           * `llm/adapters-updated`；这里再自增一次 revision 作为兜底，确保模型数量
           * 与列表立即反映新目录。失败时保留旧目录，只提示用户重试。
           */
          async function refreshModels() {
            if (refreshingModels) return
            setRefreshingModels(true)
            try {
              const result = await requestCatalogRefresh()
              if (result.ok !== true) {
                setToast({ tone: 'error', text: t('refreshFailed') })
                return
              }
              const added = result.added.length
              const updated = result.updated.length
              const removed = result.removed.length
              setToast(added + updated + removed === 0
                ? { tone: 'success', text: t('refreshUnchanged') }
                : {
                    tone: 'success',
                    text: t('refreshResult')
                      .replace('{a}', String(added))
                      .replace('{u}', String(updated))
                      .replace('{r}', String(removed)),
                  })
              setRevision(previous => previous + 1)
            } finally {
              setRefreshingModels(false)
            }
          }

          return h('section', { 'aria-label': t('title'), style: cardStyle },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
              h('h3', { style: { margin: 0, fontSize: 14, fontWeight: 500 } }, t('title')),
              h('code', { style: { fontSize: 12, color: 'var(--dsw-alias-label-secondary)' } }, ROUTE),
              h('button', {
                type: 'button', style: editStyle, disabled: saving || (!editing && !view.writable),
                onClick: () => { setDraft(''); setNotice(''); setEditing(previous => !previous) },
              }, t(editing ? 'cancel' : 'edit'))),
            editing ? h('form', { onSubmit: save, style: { display: 'flex', alignItems: 'end', gap: 8, flexWrap: 'wrap' } },
              h('label', { style: { flex: '1 1 220px', fontSize: 13 } }, t('key'),
                h('input', {
                  type: 'password', autoComplete: 'off', value: draft, style: inputStyle,
                  disabled: saving || !view.writable, 'aria-label': t('key'),
                  onChange: event => setDraft(event.target.value),
                })),
              h('button', { type: 'submit', style: buttonStyle, disabled: saving || !view.writable }, t('save'))) : null,
            h('p', { role: 'status', style: { margin: 0, fontSize: 12 } },
              view.configured ? t('configured') : t('missing')),
            h('label', { style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 } },
              h('input', {
                type: 'checkbox', role: 'switch', checked: view.overlayEnabled,
                'aria-label': t('showOverlay'), disabled: savingOverlay,
                onChange: toggleOverlay,
              }),
              t('showOverlay')),
            h('label', { style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, flexWrap: 'wrap' } },
              t('limitPlanLabel'),
              // 单选：三档互斥，避免会话页 trigger 同时塞入三档文本。
              h('select', {
                value: view.limitPlan, disabled: savingPlan,
                'aria-label': t('limitPlanLabel'),
                style: { ...inputStyle, minHeight: 28, width: 'auto', padding: '2px 8px' },
                onChange: changeLimitPlan,
              },
              LIMIT_PLANS.map(plan => h('option', { key: plan, value: plan }, planLabel(plan, t))))),
            h('p', { style: { margin: 0, fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' } }, t('limitPlanHint')),
            h('label', { style: { display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, flexWrap: 'wrap' } },
              t('sortLabel'),
              h('select', {
                value: view.sortMode, disabled: savingSort,
                'aria-label': t('sortLabel'),
                style: { ...inputStyle, minHeight: 28, width: 'auto', padding: '2px 8px' },
                onChange: changeSortMode,
              },
              SORT_MODES.map(mode => h('option', { key: mode, value: mode }, sortLabel(mode, t))))),
            h('p', { style: { margin: 0, fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' } }, t('sortHint')),
            notice ? h('p', { role: 'status', style: { margin: 0, fontSize: 12 } }, notice) : null,
            view.error ? h('p', { role: 'alert', style: { margin: 0, fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' } }, view.error) : null,
            h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
              h('details', { style: { flex: 1, minWidth: 0 } },
                h('summary', { style: { cursor: 'pointer', fontSize: 13 } }, `${view.models.length} ${t('models')}`),
                view.models.length === 0
                  ? h('p', { style: { fontSize: 13 } }, t('empty'))
                  : h('div', { style: { maxHeight: 320, overflow: 'auto', fontSize: 13 } },
                    groupByVendor(view.models, quota?.vendors ?? {}, t('vendorOther'))
                      .map(group => h('section', { key: group.key, style: { marginTop: 6 } },
                        h('div', {
                          style: { fontSize: 12, fontWeight: 500, color: 'var(--dsw-alias-label-secondary)', marginBottom: 2 },
                        }, `${group.label} · ${group.models.length}`),
                        h('ul', { style: { margin: 0, paddingLeft: 20 } },
                          group.models.map(model => h('li', { key: model.id, style: { marginBottom: 2 } },
                            // 只显示人类可读名：id 与 name 几乎总是同义。
                            model.name,
                            // 区域受限图标紧跟名称：合规信息比额度更该被先看到。
                            quota === null ? null : h(RegionLimitedTipMark, {
                              traits: quota.traits?.[model.id], t, modelId: model.id,
                            }),
                            quota === null || quota.limits[model.id] === undefined
                              ? null
                              : h('div', {
                                  style: { fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' },
                                }, formatLimits(quota.limits[model.id], quota.plans,
                                  { go: t('limGo'), 'go-plus': t('limPlus'), 'go-teams': t('limTeams') }, t)))))))),
                // 额度单位容易被读成账户余额，这里显式说明它是"等值用量刻度"。
                quota === null ? null : h('p', {
                  style: { margin: '4px 0 0', fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' },
                }, t('limHint'))),
              h('button', {
                type: 'button', style: refreshStyle, disabled: refreshingModels,
                title: t('refreshModels'), 'aria-label': t('refreshModels'),
                onClick: refreshModels,
              }, refreshingModels ? t('refreshModelsBusy') : t('refreshModels'))),
            toast === null ? null : h('div', {
              role: 'status', 'aria-live': 'polite',
              style: Object.assign({}, toastStyle, toast.tone === 'error'
                ? { color: 'var(--dsw-alias-state-error-primary)' } : null),
            }, toast.text)
          )
        }

        /**
         * 帧级悬浮用量面板。
         * 展示与否由插件配置决定（未配置即默认开启）；位置、固定位置、固定展开与
         * 展开尺寸是浏览器本地界面偏好。关闭按钮写入插件配置，模型页开关通过
         * settings/document-updated 事件同步关闭。
         */
        function BalanceOverlay({ t }) {
          // null 表示配置尚未读到：此时既不渲染也不查询，避免开关关闭时闪现面板。
          const [enabled, setEnabled] = React.useState(null)
          const [envelope, setEnvelope] = React.useState(null)
          // 三态形态：ring（默认收缩）→ brief（悬停）→ full（点击展开）。
          // 只有 brief 响应鼠标移出；full 必须由「收起」按钮显式降级，便于阅读三个窗口。
          const [mode, setMode] = React.useState(OVERLAY_MODE_RING)
          // 拖拽与调整大小期间即使指针越过锚点边界也不降级，否则拖到视口边缘会突然变回收缩态。
          const [dragging, setDragging] = React.useState(false)
          const [resizing, setResizing] = React.useState(false)
          const [pinned, setPinned] = React.useState(() => readFlag(OVERLAY_PINNED_KEY))
          // null 表示未调整过：宽度取默认值、高度随内容自适应。
          const [size, setSize] = React.useState(() => readOverlaySize())
          const [pos, setPos] = React.useState(null)
          const [nonce, setNonce] = React.useState(0)
          // 手动刷新的可见状态：请求进行中（图标转为加载动画，按钮禁用）。
          const [refreshing, setRefreshing] = React.useState(false)
          const [saving, setSaving] = React.useState(false)
          const [writeError, setWriteError] = React.useState('')

          React.useEffect(() => {
            let active = true
            let generation = 0
            /** 展示与否只由配置文档决定；后到的读取不得覆盖新值。 */
            async function refreshEnabled() {
              const current = ++generation
              const next = await readOverlayEnabled(ctx)
              if (!active || current !== generation) return
              setEnabled(next)
              // 隐藏期间不残留形态：锚点已卸载，mouseleave 不会再补上，
              // 否则重新打开开关时悬浮窗会停在 brief/full 而不是默认的收缩态。
              if (next !== true) setMode(OVERLAY_MODE_RING)
            }
            void refreshEnabled()
            const disposers = [
              ctx.remote.$on('settings/document-updated', (ns) => { if (ns === NS) void refreshEnabled() }),
            ]
            return () => { active = false; generation++; for (const dispose of disposers) dispose() }
          }, [])

          React.useEffect(() => {
            let active = true
            let generation = 0
            const controller = new AbortController()
            /** 手动刷新与自动刷新共用同一个查询入口；最小化时仍继续刷新。 */
            async function load() {
              const current = ++generation
              const next = await queryBalance(controller.signal)
              if (!active || current !== generation) return
              setEnvelope(next)
              // 查询落地即结束「刷新中」；自动刷新同样清一次，避免状态悬挂。
              setRefreshing(false)
            }
            if (enabled !== true) return () => { active = false; generation++; controller.abort() }
            void load()
            const timer = setInterval(() => { void load() }, OVERLAY_REFRESH_MS)
            const disposers = [ctx.remote.$on('credentials/reference-updated', () => { void load() })]
            return () => {
              active = false
              generation++
              controller.abort()
              clearInterval(timer)
              for (const dispose of disposers) dispose()
            }
          }, [enabled, nonce])

          /**
           * 形态、位置、尺寸与数据（行数变化会改变面板高度）都会改变锚点几何
           * （也就是被减除的 no-drag 区域）。Electron 只在 app-region 计算值变化时
           * 重算拖拽区，所以每次几何变化都补一次脉冲。
           */
          React.useEffect(() => { pulseWindowDragRecall() }, [mode, pos, size, envelope])

          /**
           * 手动刷新：请求进行中按钮已禁用，这里不需要额外的节流窗口。
           * 曾经的 10 秒节流按「上次查询完成时刻」重新计时，导致动画结束后还要再等一整窗，
           * 且自动刷新也会重置它；现在只保留「同时只允许一个请求」这一层保护。
           */
          function requestRefresh() {
            setRefreshing(true)
            setNonce(previous => previous + 1)
          }

          /**
           * 「刷新中」的兜底上限：客户端查询本身没有超时，若请求异常挂起，
           * 没有这一层按钮就会被永久锁死；到点只解除禁用，迟到结果仍按代际规则丢弃。
           */
          React.useEffect(() => {
            if (!refreshing) return
            const timer = setTimeout(() => setRefreshing(false), REFRESHING_MAX_MS)
            return () => clearTimeout(timer)
          }, [refreshing])

          /** 关闭 = 把插件配置的展示开关写成 false，模型页开关随之同步关闭。 */
          async function closeOverlay() {
            if (saving) return
            setSaving(true)
            setWriteError('')
            try {
              const message = await writeOverlayEnabled(ctx, false)
              if (message !== undefined) { setWriteError(message); return }
              // 乐观隐藏；宿主随后广播的 settings/document-updated 会确认同一结果。
              setEnabled(false)
            } catch (error) {
              setWriteError(String(error))
            } finally {
              setSaving(false)
            }
          }

          /** 固定后位置锁定：拖拽不再生效，位置保持固定时的值。 */
          function togglePinned() {
            const next = !pinned
            setPinned(next)
            writeFlag(OVERLAY_PINNED_KEY, next)
          }

          /**
           * 切换 brief 与 full。
           * brief → full：点击「展开」显示全部余量窗口；
           * full → brief：点击「收起」回到长条形态，指针若仍在悬浮窗上就停在这里，
           * 直到移出才按正常逻辑回到收缩态。full 形态对鼠标移出不做响应。
           */
          function toggleFullFromBrief() {
            setMode(previous => previous === OVERLAY_MODE_FULL ? OVERLAY_MODE_BRIEF : OVERLAY_MODE_FULL)
          }

          /** 标题栏按钮上的 pointerdown 不得冒泡成拖拽。 */
          function stopDrag(event) {
            if (typeof event.stopPropagation === 'function') event.stopPropagation()
          }

          /**
           * 拖拽移动悬浮窗。
           * 处理器只绑在锚点上（面板的标题栏与内容区都冒泡到这里），因此 `currentTarget`
           * 恒为锚点；锚点同时是 `position: absolute` 的定位元素，其 `offsetParent`
           * 才是 frame。若改成取面板元素，面板的 `offsetParent` 会解析到锚点自身，
           * 可用范围被钳制为 0，表现为拖不动。
           */
          function startDrag(event) {
            if (pinned) return
            setDragging(true)
            const anchor = event.currentTarget
            const frame = anchor && anchor.offsetParent
            if (!anchor || !frame) return
            const anchorRect = anchor.getBoundingClientRect()
            const frameRect = frame.getBoundingClientRect()
            const startX = event.clientX
            const startY = event.clientY
            const maxX = Math.max(0, frameRect.width - anchorRect.width)
            const maxY = Math.max(0, frameRect.height - anchorRect.height)
            const origin = {
              x: Math.min(Math.max(0, anchorRect.left - frameRect.left), maxX),
              y: Math.min(Math.max(0, anchorRect.top - frameRect.top), maxY),
            }
            let latest = origin
            if (typeof event.preventDefault === 'function') event.preventDefault()
            const move = moveEvent => {
              latest = {
                x: Math.min(Math.max(0, origin.x + moveEvent.clientX - startX), maxX),
                y: Math.min(Math.max(0, origin.y + moveEvent.clientY - startY), maxY),
              }
              overlayDragMovedAt = Date.now()
              setPos(latest)
            }
            const finish = () => {
              setDragging(false)
              window.removeEventListener('pointermove', move)
              window.removeEventListener('pointerup', finish)
              try { window.localStorage.setItem(OVERLAY_POS_KEY, JSON.stringify(latest)) } catch { /* 忽略不可写存储 */ }
            }
            window.addEventListener('pointermove', move)
            window.addEventListener('pointerup', finish)
            setPos(origin)
          }

          React.useEffect(() => {
            try {
              const raw = window.localStorage.getItem(OVERLAY_POS_KEY)
              if (raw === null) return
              const parsed = JSON.parse(raw)
              if (!isRecord(parsed) || typeof parsed.x !== 'number' || typeof parsed.y !== 'number') return
              // 视口缩小后越界的位置回退到默认角落。
              if (parsed.x < 0 || parsed.y < 0) return
              if (parsed.x > window.innerWidth - 40 || parsed.y > window.innerHeight - 40) return
              setPos({ x: parsed.x, y: parsed.y })
            } catch { /* 位置只是偏好，读取失败保持默认 */ }
          }, [])

          /**
           * 调整大小的起始尺寸。未调整过时取默认宽度与面板实测高度：面板是
           * `box-sizing: border-box`，实测矩形与随后写入的宽高在同一坐标系，
           * 因此开始拖动不会跳变。
           */
          function resizeOrigin(event) {
            if (size !== null) return { width: size.width, height: size.height }
            const panelElement = event.currentTarget && event.currentTarget.offsetParent
            const panelRect = panelElement && typeof panelElement.getBoundingClientRect === 'function'
              ? panelElement.getBoundingClientRect() : null
            return {
              width: OVERLAY_DEFAULT_WIDTH,
              height: panelRect && Number.isFinite(panelRect.height) ? panelRect.height : OVERLAY_MIN_HEIGHT,
            }
          }

          /**
           * 调整展开面板大小。
           * 手柄绑定在面板右下角，其 `pointerdown` 必须阻止冒泡，否则会同时触发锚点的移动拖拽。
           * 位移经 `clampOverlaySize` 收敛到最小与最大尺寸之间；手柄自身的拖动被记录，
           * 拖拽区重算由几何副作用统一补。
           */
          function startResize(event) {
            stopDrag(event)
            if (typeof event.preventDefault === 'function') event.preventDefault()
            const start = resizeOrigin(event)
            const startX = event.clientX
            const startY = event.clientY
            let latest = clampOverlaySize(start)
            setResizing(true)
            const move = moveEvent => {
              latest = clampOverlaySize({
                width: start.width + moveEvent.clientX - startX,
                height: start.height + moveEvent.clientY - startY,
              })
              setSize(latest)
            }
            const finish = () => {
              setResizing(false)
              setSize(latest)
              writeOverlaySize(latest)
              window.removeEventListener('pointermove', move)
              window.removeEventListener('pointerup', finish)
            }
            window.addEventListener('pointermove', move)
            window.addEventListener('pointerup', finish)
          }

          /** 键盘调整大小：方向键各按一个步长收放，与鼠标调整共用同一套起始尺寸与边界钳制。 */
          function resizeFromKeyboard(event) {
            const delta = {
              ArrowLeft: { width: -OVERLAY_RESIZE_STEP, height: 0 },
              ArrowRight: { width: OVERLAY_RESIZE_STEP, height: 0 },
              ArrowUp: { width: 0, height: -OVERLAY_RESIZE_STEP },
              ArrowDown: { width: 0, height: OVERLAY_RESIZE_STEP },
            }[event.key]
            if (delta === undefined) return
            if (typeof event.preventDefault === 'function') event.preventDefault()
            const origin = resizeOrigin(event)
            const next = clampOverlaySize({
              width: origin.width + delta.width,
              height: origin.height + delta.height,
            })
            setSize(next)
            writeOverlaySize(next)
          }

          if (enabled !== true) return null

          // 锚点常驻并承载悬浮判定与整块拖拽：徽章与面板互为内层内容，
          // 切换内容不会重建锚点，因此不会反复触发 mouseleave 造成抖动。
          // 窗口拖拽区减除有两道保险：
          // ① `tabIndex: -1` 让锚点命中宿主 base.css 的交互元素规则
          //    （`html[data-platform=darwin] :is(…,[tabindex],…){-webkit-app-region:no-drag}`，
          //    属性选择器不看取值，-1 因此不进 Tab 顺序）——这是宿主自己维护的机制，最可靠；
          // ② 内联声明两种拼写，避免依赖具体的 CSSOM 别名（不同引擎只暴露其中一种）。
          // 宿主按几何而非层级合成拖拽区：悬浮窗移到顶部与对话头、侧栏 logo 行重叠时，
          // 若不减除，按下拖动会变成拖动整个窗口。
          const anchorStyle = {
            position: 'absolute', WebkitAppRegion: 'no-drag', webkitAppRegion: 'no-drag',
            ...(pos === null ? { right: 16, bottom: 16 } : { left: pos.x, top: pos.y }),
          }
          const anchorProps = {
            style: anchorStyle, tabIndex: -1,
            // 指针进入收缩态即升为 brief；进入 brief 后只在移出时降级。
            onMouseEnter: () => setMode(previous => previous === OVERLAY_MODE_RING ? OVERLAY_MODE_BRIEF : previous),
            onMouseLeave: () => {
              if (dragging || resizing) return
              // full 只由「收起」按钮降级：指针移出时不回收，便于读完三个窗口。
              setMode(previous => previous === OVERLAY_MODE_FULL ? previous : OVERLAY_MODE_RING)
            },
            onPointerDown: startDrag,
          }
          // 展开尺寸：未调整过宽度取默认值、高度随内容自适应；调整过则两者都用存储值。
          const panelStyle = {
            ...overlayStyle,
            width: size === null ? OVERLAY_DEFAULT_WIDTH : size.width,
            ...(size === null ? {} : { height: size.height, gridTemplateRows: 'auto minmax(0, 1fr)' }),
          }
          const rolling = envelope !== null && envelope.ok === true ? envelope.usage.rolling : undefined
          const rollingPercent = isRecord(rolling) && typeof rolling.percent === 'number'
            ? Math.min(100, Math.max(0, Math.round(rolling.percent)))
            : null
          const pinLabel = t(pinned ? 'unpinOverlay' : 'pinOverlay')
          const pinButton = h(TipButton, {
            tip: pinLabel,
            buttonProps: {
              type: 'button', 'aria-pressed': pinned, onPointerDown: stopDrag,
              'data-opencode-go-live-overlay': 'pin',
              style: {
                ...overlayIconButtonStyle,
                color: pinned ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-label-secondary)',
              },
              onClick: togglePinned,
            },
          }, pinIcon(pinned))
          // 展开／收起按钮：brief 中显示「展开」，full 中显示「收起」。
          const isFull = mode === OVERLAY_MODE_FULL
          const expandLabel = t(isFull ? 'collapseOverlay' : 'expandOverlay')
          const expandButton = h(TipButton, {
            tip: expandLabel,
            buttonProps: {
              type: 'button', 'aria-pressed': isFull, 'data-opencode-go-live-overlay': 'expand',
              onPointerDown: stopDrag, style: overlayIconButtonStyle,
              onClick: toggleFullFromBrief,
            },
          }, expandIcon(isFull ? OVERLAY_MODE_BRIEF : OVERLAY_MODE_FULL))
          // 刷新按钮的两种状态：空闲可点、请求进行中（图标转为加载动画并禁用）。
          const refreshLabel = t(refreshing ? 'refreshing' : 'refresh')
          const refreshIcon = refreshing
            ? spinnerIcon(prefersReducedMotion() ? {} : {
              animation: `${SPIN_ANIMATION_NAME} ${SPIN_DURATION_MS}ms linear infinite`,
            })
            : '⟳'
          const refreshButton = h(TipButton, {
            tip: refreshLabel,
            buttonProps: {
              type: 'button', onPointerDown: stopDrag, disabled: refreshing,
              'data-opencode-go-live-overlay': 'refresh',
              'aria-busy': refreshing,
              style: refreshing
                ? { ...overlayIconButtonStyle, opacity: 0.5, cursor: 'default' }
                : overlayIconButtonStyle,
              onClick: requestRefresh,
            },
          }, refreshIcon)

          const closeButton = h(TipButton, {
            tip: t('closeOverlay'),
            buttonProps: {
              type: 'button', onPointerDown: stopDrag, disabled: saving,
              'data-opencode-go-live-overlay': 'close',
              style: overlayIconButtonStyle,
              onClick: closeOverlay,
            },
          }, '×')

          if (mode === OVERLAY_MODE_RING) {
            // 收缩态：圆环弧长即 5 小时窗口已用占比，右侧同色文字给出精确数字。
            // 无按钮——指针进入即升级为 brief，所有操作入口在那里。
            const ringText = rollingPercent === null
              ? `${t('chipTitle')}-${t(envelope !== null && envelope.ok === false ? 'chipFailed' : 'chipPending')}`
              : `${t('chipTitle')}-${rollingPercent}%`
            return h('div', anchorProps,
            // 不加悬浮提示：指针进入收缩态立即升为长条态，提示来不及显示；
            // 触摸设备没有 hover，同样用不到。`aria-label` 仍然给读屏软件。
            h('div', {
              'data-opencode-go-live-overlay': 'ring-chip',
              style: ringChipStyle,
              // 触摸设备没有 hover：点击收缩态进入 brief，作为唯一的进入入口。
              onClick: () => { if (!draggedRecently()) setMode(OVERLAY_MODE_BRIEF) },
              title: t('restoreOverlay'), 'aria-label': t('restoreOverlay'), role: 'button', tabIndex: 0,
              onKeyDown: event => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                if (typeof event.preventDefault === 'function') event.preventDefault()
                setMode(OVERLAY_MODE_BRIEF)
              },
            },
            ringIcon(rollingPercent, rollingPercent === null ? null : barColor(rolling)),
            h('span', { style: ringLabelStyle }, ringText)))
          }

          if (mode === OVERLAY_MODE_BRIEF) {
            // 悬停态：沿用原 chip 的长条形态（横条 + 百分比），补全全部操作按钮。
            return h('div', anchorProps,
            h('div', { 'data-opencode-go-live-overlay': 'chip', style: chipStyle },
              // 主体是纯展示：只有「展开」按钮能进入完整态，点击主体不再触发。
              h('span', { 'data-opencode-go-live-overlay': 'chip-main', style: chipMainStyle },
              h('span', { style: { fontWeight: 500 } }, t('chipTitle')),
              h('div', { style: { ...trackStyle, width: 56 } },
                rollingPercent === null
                  ? null
                  : h('div', { style: { height: '100%', width: `${rollingPercent}%`, background: barColor(rolling), borderRadius: 2 } })),
              h('span', { style: { color: 'var(--dsw-alias-label-secondary)', fontVariantNumeric: 'tabular-nums' } },
                rollingPercent === null
                  ? t(envelope !== null && envelope.ok === false ? 'chipFailed' : 'chipPending')
                  : `${rollingPercent}%`)),
              expandButton,
              pinButton,
              refreshButton,
              closeButton))
          }

          const failed = envelope !== null && envelope.ok === false
          const rows = []
          for (const [key, label] of usageWindows) {
            const window = envelope !== null && envelope.ok === true ? envelope.usage[key] : undefined
            if (!isRecord(window) || typeof window.percent !== 'number') continue
            const percent = Math.min(100, Math.max(0, Math.round(window.percent)))
            const reset = resetLabel(window, t)
            rows.push(h('div', { key, style: { display: 'grid', gap: 4 } },
              h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: 8 } },
                h('span', null, t(label)),
                h('span', { style: { color: 'var(--dsw-alias-label-secondary)' } }, `${percent}%`)),
              h('div', { style: trackStyle },
                h('div', { style: { height: '100%', width: `${percent}%`, background: barColor(window), borderRadius: 2 } })),
              reset === null ? null : h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' } }, reset)))
          }
          const checked = envelope !== null && envelope.ok === true && typeof envelope.checkedAt === 'string'
            ? formatClock(envelope.checkedAt)
            : null

          return h('div', anchorProps,
          h('section', {
            role: 'region', 'aria-label': t('overlayTitle'),
            'data-opencode-go-live-overlay': 'panel',
            style: panelStyle,
          },
          // 加载动画的 keyframes 随面板一起注入（style 元素不参与 grid 布局）。
          h('style', null, spinStyleSheet),
          h('div', { style: overlayTitleStyle },
            h('span', { style: { flex: 1 } }, t('overlayTitle')),
            expandButton,
            pinButton,
            refreshButton,
            closeButton),
          h('div', { style: overlayBodyStyle },
            failed
              ? h('div', { role: 'alert', style: { color: 'var(--dsw-alias-state-error-primary)' } },
                t(Object.hasOwn(errorKeys, envelope.code) ? errorKeys[envelope.code] : 'errorUnknown'))
              : rows.length === 0
                ? h('div', { style: { color: 'var(--dsw-alias-label-secondary)' } }, t('loading'))
                : rows,
            writeError
              ? h('div', { role: 'alert', style: { color: 'var(--dsw-alias-state-error-primary)', fontSize: 11 } }, writeError)
              : null,
            checked === null
              ? null
              : h('div', { style: { fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' } }, `${t('updatedAtPrefix')} ${checked}`)),
          h('div', {
            role: 'separator', tabIndex: 0,
            'data-opencode-go-live-overlay': 'resize',
            'aria-label': t('resizeOverlay'), title: t('resizeOverlay'),
            onPointerDown: startResize, onKeyDown: resizeFromKeyboard,
            style: overlayResizeHandleStyle,
          }, resizeIcon())))
        }

        /**
         * 会话页模型选择器的额度标签。
         *
         * 宿主按会话实例化该插槽，每次渲染都会带上 provider/model/placement；这里只
         * 订阅设置与额度两个数据源，不持有交互状态。宿主在目录尚未加载、或所选模型
         * 不在显示目录里时不会调用插槽，因此无需处理空选择。
         */
        function LiveModelLabel({ provider, model, placement, resolveText, t }) {
          // 额度与档位来自模块级 store：一次菜单打开只读一次，且重开时首帧即带数据。
          const { quota, plan } = useLimits(ctx)
          return h(ModelLabel, {
            provider, model, placement, resolveText, t,
            // 尚未加载时用默认档：此时也没有额度可显示，档位不影响渲染结果。
            plan: plan === null ? DEFAULT_LIMIT_PLAN : plan,
            limits: quota === null ? undefined : quota.limits,
            traits: quota === null ? undefined : quota.traits?.[model.id],
          })
        }

        ctx.slots.inject(MODEL_LABEL_SLOT, () => ctx.slots.register({
          name: MODEL_LABEL_SLOT, locale: 'opencodeGoLive',
        }, LiveModelLabel))
        ctx.slots.inject('settings.models.footer', () => ctx.slots.register({
          name: 'settings.models.footer', id: ROUTE, locale: 'opencodeGoLive',
        }, LiveProviderCard))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'opencode-go-live-balance', order: 100, locale: 'opencodeGoLive',
        }, BalanceOverlay))
      },
    }
  },
})
