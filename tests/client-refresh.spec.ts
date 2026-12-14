import { strict as assert } from 'node:assert'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'

/** 等待客户端的异步请求与 React 状态更新完成。 */
const settle = (): Promise<void> => new Promise(resolve => setImmediate(resolve))

interface Element {
  type: string
  props: Record<string, any>
  children: unknown[]
}

/** 在纯对象元素树中寻找一个指定节点。 */
function find(node: unknown, predicate: (element: Element) => boolean): Element | undefined {
  if (Array.isArray(node)) return node.map(child => find(child, predicate)).find(Boolean)
  if (typeof node !== 'object' || node === null) return undefined
  const element = node as Element
  if (predicate(element)) return element
  return (element.children ?? []).map(child => find(child, predicate)).find(Boolean)
}

/** 按文案定位按钮；`t` 函数来自词典，因此不与具体语言耦合。 */
function buttonLabeled(tree: unknown, label: string): Element | undefined {
  return find(tree, node => node.type === 'button' && node.children[0] === label)
}

/** 卡片在 fetch 上的调用记录。 */
interface FetchCall {
  url: string
  method: string
}

/**
 * 在 `node:vm` 沙箱里加载真实 client bundle，并返回最小可用的挂载面。
 *
 * 只桩掉 React（用对象树代替 DOM）与宿主 ctx 中被本功能触达的服务；
 * 目录刷新走宿主路由，因此用 fetch 替身捕获请求并注入响应包。
 */
async function mountCard(
  envelope: unknown,
  overrideFetch?: () => Promise<Response>,
  /** 卡片里展示的模型；默认只有一个 m1。 */
  models: { id: string; name: string }[] = [{ id: 'm1', name: 'M1' }],
  /** 宿主提供哪一代目录读取器；`none` 模拟两代都不存在的宿主。 */
  catalogApi: 'session' | 'models' | 'none' = 'session',
): Promise<{
  render: () => Element
  dictionary: Record<string, string>
  calls: FetchCall[]
  slots: string[]
  /** 卡片对设置服务发起的写入记录。 */
  mutations: { ns: string; ops: unknown[]; revision: unknown }[]
}> {
  let registration: { id: string; factory: (require: (name: string) => unknown) => any } | undefined
  const client = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const calls: FetchCall[] = []
  const mutations: { ns: string; ops: unknown[]; revision: unknown }[] = []
  const sandbox: Record<string, any> = {
    window: {
      innerWidth: 1280,
      innerHeight: 800,
      localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
      sessionStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
      requestAnimationFrame: (callback: () => void) => { callback(); return 1 },
      matchMedia: () => ({ matches: false }),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    },
    document: {
      documentElement: { dataset: { platform: 'darwin' } },
      body: { setAttribute: () => undefined, removeAttribute: () => undefined },
    },
    // 目录刷新请求与其它路由共用同一个 `fetch`：按 URL 区分并记录方法与地址。
    fetch: overrideFetch ?? (async (url: string, init?: { method?: string }) => {
      calls.push({ url, method: init?.method ?? 'GET' })
      return new Response(JSON.stringify(envelope), { status: 200, headers: { 'content-type': 'application/json' } })
    }),
    Response,
    AbortController,
    setInterval,
    clearInterval,
    // 卡片的瞬态提示会挂一个 3.2s 定时器；沙箱里让它不阻塞测试进程退出。
    setTimeout: (callback: () => void, delay?: number) => {
      const timer = setTimeout(callback, delay)
      timer.unref?.()
      return timer
    },
    clearTimeout,
  }
  sandbox.window.__ModuleLoader__ = { load: (entry: typeof registration) => { registration = entry } }
  runInNewContext(client, sandbox)
  assert.ok(registration, 'client bundle 应通过 __ModuleLoader__ 注册自己')

  // 与 mountModelLabel 同构：函数组件在 createElement 时展开，hook 按"槽位路径"隔离。
  // 卡片现在会渲染 RegionLimitedTipMark 这类带 hook 的子组件，索引式 hook 会让
  // 父卡片与子组件共用计数器，真实 React 会因 hook 数量不一致而崩溃。
  const hooks = new Map<string, { state: unknown[]; effects: { deps: unknown[]; dispose?: () => void }[] }>()
  const pending: { run: () => () => void; slot: string; index: number; deps: unknown[] }[] = []
  let cursor = 0
  let currentSlot = 'card'
  /** 取当前组件的 hook 槽位，首次出现时创建。 */
  function slotOf(name: string) {
    let slot = hooks.get(name)
    if (slot === undefined) { slot = { state: [], effects: [] }; hooks.set(name, slot) }
    return slot
  }
  const React = {
    createElement: (type: unknown, props: Record<string, any> | null, ...children: unknown[]): any => {
      if (typeof type === 'function') {
        const savedSlot = currentSlot
        const savedCursor = cursor
        currentSlot = `${savedSlot}/${(type as Function).name || 'anon'}`
        cursor = 0
        try {
          const childArgs = children.length === 0 ? undefined : children.length === 1 ? children[0] : children
          return (type as Function)({ ...(props ?? {}), children: childArgs })
        } finally {
          currentSlot = savedSlot
          cursor = savedCursor
        }
      }
      return { type, props: props ?? {}, children }
    },
    useState(initial: unknown) {
      const slot = slotOf(currentSlot)
      const index = cursor++
      if (!(index in slot.state)) slot.state[index] = typeof initial === 'function' ? (initial as () => unknown)() : initial
      return [slot.state[index], (next: any) => { slot.state[index] = typeof next === 'function' ? next(slot.state[index]) : next }]
    },
    useEffect(run: () => () => void, deps: unknown[]) {
      const slot = slotOf(currentSlot)
      const index = cursor++
      const previous = slot.effects[index]
      if (previous === undefined || deps.some((value, position) => value !== previous.deps[position])) {
        previous?.dispose?.()
        pending.push({ run, slot: currentSlot, index, deps })
      }
    },
  }
  const extension = registration!.factory(() => React)

  const components = new Map<string, (props: { t: (key: string) => string }) => Element>()
  const slots: string[] = []
  let dictionary: Record<string, string> = {}
  const catalog = async () => ({
    ok: true,
    value: { groups: [{ id: 'opencode-go-live', models }], failures: [] },
  })
  const ctx = {
    get: (name: string) => name === 'remote.models' && catalogApi === 'models' ? { catalog } : undefined,
    effect: (setup: () => () => void) => { setup() },
    locale: {
      register: (_ns: string, copy: { zh: Record<string, string> }) => {
        dictionary = copy.zh
        return () => {}
      },
    },
    slots: {
      inject: (name: string, register: () => void) => { slots.push(name); register() },
      register: (meta: { name: string }, render: (props: { t: (key: string) => string }) => Element) => {
        components.set(meta.name, render)
      },
    },
    remote: {
      settings: {
        describe: async () => ({
          ok: true,
          value: {
            namespaces: [{
              ns: 'llm-opencode-go-live',
              value: { apiKeyEnv: 'OPENCODE_GO_LIVE_API_KEY', showBalanceOverlay: true },
              revision: 1,
            }],
          },
        }),
        mutate: async (ns: string, ops: unknown[], revision: unknown) => {
          mutations.push({ ns, ops, revision })
          return { ok: true, value: { ns, value: {} } }
        },
      },
      session: catalogApi === 'session' ? { modelCatalog: catalog } : {},
      credentials: {
        describe: async () => ({ ok: true, value: { OPENCODE_GO_LIVE_API_KEY: { configured: true, writable: true } } }),
      },
      $on: () => () => undefined,
    },
  }
  extension.apply(ctx)
  assert.deepEqual(slots, ['conversation.input.model.label', 'settings.models.footer', 'shell.overlay'])
  const component = components.get('settings.models.footer')
  assert.ok(component, '应注册模型提供商卡片')

  /** 执行一次渲染，并运行这次渲染新注册的 effect。 */
  function render(): Element {
    currentSlot = 'card'
    cursor = 0
    const tree = component!({ t: (key: string) => dictionary[key]! })
    for (const next of pending.splice(0)) {
      slotOf(next.slot).effects[next.index] = { deps: next.deps, dispose: next.run() }
    }
    return tree
  }
  render()
  await settle()
  return { render, dictionary, calls, slots, mutations }
}

test('新版宿主通过 models.catalog 加载供应商模型', async () => {
  const { render } = await mountCard(undefined, undefined, [{ id: 'new-model', name: 'New Model' }], 'models')
  const tree = render()
  assert.ok(find(tree, node => node.type === 'li' && node.children.includes('New Model')))
})

test('两代目录读取器都不存在时给出明确错误，而不是抛未捕获异常', async () => {
  // 宿主版本错配（remote 命名空间被裁剪、或未来再迁一次）时，卡片必须能渲染出
  // 一条可读的诊断，而不是让整个 Models 页因为 undefined 调用而白屏。
  const { render } = await mountCard(undefined, undefined, undefined, 'none')
  const tree = render()
  assert.ok(tree !== undefined, '卡片应当照常渲染')
  const text = JSON.stringify(tree)
  // 必须是插件自己的诊断，而不是把 TypeError 渲染给用户。
  assert.match(text, /neither remote\.models\.catalog nor remote\.session\.modelCatalog/)
  assert.doesNotMatch(text, /modelCatalog is not a function/)
  assert.doesNotMatch(text, /TypeError/)
})

test('模型提供商卡片提供刷新按钮，点击后以 POST 调用主动刷新路由', async () => {
  const { render, dictionary, calls } = await mountCard({
    ok: true, checkedAt: new Date().toISOString(), total: 3,
    added: ['a', 'b'], updated: ['d'], removed: ['c'],
  })
  let tree = render()
  const button = buttonLabeled(tree, dictionary.refreshModels)
  assert.ok(button, '卡片应渲染「刷新模型列表」按钮，且位于模型提供商卡片内')
  assert.equal(button.props.type, 'button')
  assert.equal(button.props.disabled, false)

  button.props.onClick()
  tree = render()
  // 请求未返回前按钮进入刷新态并被禁用，避免连点叠加请求。
  assert.equal(buttonLabeled(tree, dictionary.refreshModelsBusy)?.props.disabled, true)
  await settle()
  await settle()

  // 卡片挂载时还会读一次套餐额度（GET /limits）；这里只关心主动刷新那一笔。
  assert.deepEqual(calls.filter(call => call.url === '/api/opencode-go-live/refresh'),
    [{ url: '/api/opencode-go-live/refresh', method: 'POST' }])
  tree = render()
  const expected = dictionary.refreshResult
    .replace('{a}', '2')
    .replace('{u}', '1')
    .replace('{r}', '1')
  const toast = find(tree, node => node.type === 'div' && node.props.role === 'status' && node.children[0] === expected)
  assert.ok(toast, `应显示变化提示：${expected}`)
  // 提示是瞬态浮层：固定定位、不拦截点击。
  assert.equal(toast.props.style.position, 'fixed')
  assert.equal(toast.props.style.pointerEvents, 'none')
  // 刷新结束后按钮恢复可点。
  assert.equal(buttonLabeled(tree, dictionary.refreshModels)?.props.disabled, false)
})

test('刷新结果没有变化时提示「已是最新」而不是三个零', async () => {
  const { render, dictionary } = await mountCard({
    ok: true, checkedAt: new Date().toISOString(), total: 1, added: [], updated: [], removed: [],
  })
  let tree = render()
  buttonLabeled(tree, dictionary.refreshModels)!.props.onClick()
  await settle()
  await settle()
  tree = render()
  assert.ok(find(tree, node => node.type === 'div' && node.children[0] === dictionary.refreshUnchanged))
})

test('刷新失败时提示保旧目录，且不渲染变化数字', async () => {
  const { render, dictionary } = await mountCard({
    ok: false, code: 'REFRESH_FAILED', message: 'boom',
  })
  let tree = render()
  buttonLabeled(tree, dictionary.refreshModels)!.props.onClick()
  await settle()
  await settle()
  tree = render()
  const failed = find(tree, node => node.type === 'div' && node.children[0] === dictionary.refreshFailed)
  assert.ok(failed, '失败时应提示已保留上次成功目录')
  assert.equal(failed.props.style.color, 'var(--dsw-alias-state-error-primary)')
  assert.equal(buttonLabeled(tree, dictionary.refreshModels)?.props.disabled, false)
})

test('响应包结构异常时按失败处理，不把异常结构渲染成数字', async () => {
  const { render, dictionary } = await mountCard({ ok: true, added: 'nope' })
  let tree = render()
  buttonLabeled(tree, dictionary.refreshModels)!.props.onClick()
  await settle()
  await settle()
  tree = render()
  assert.ok(find(tree, node => node.type === 'div' && node.children[0] === dictionary.refreshFailed))
})

test('网络失败（旧宿主未注册该路由）时按失败处理', async () => {
  const { render, dictionary } = await mountCard(undefined, async () => { throw new TypeError('network down') })
  let tree = render()
  buttonLabeled(tree, dictionary.refreshModels)!.props.onClick()
  await settle()
  await settle()
  tree = render()
  assert.ok(find(tree, node => node.type === 'div' && node.children[0] === dictionary.refreshFailed))
  assert.equal(buttonLabeled(tree, dictionary.refreshModels)?.props.disabled, false)
})

test('模型行并列显示三档额度，缺失档位与无额度模型显示横杠', async () => {
  const { render, dictionary } = await mountCard({
    ok: true, checkedAt: new Date().toISOString(),
    plans: ['go', 'go-plus', 'go-teams'],
    limits: {
      // 三档都有：15 / 60 / 20
      full: { go: 15, 'go-plus': 60, 'go-teams': 20 },
      // 只给 Go：其余两档显示横杠
      partial: { go: 30 },
      // null 表示不计量（免费模型）
      free: { go: null, 'go-plus': null, 'go-teams': null },
    },
  }, undefined, [{ id: 'full', name: 'Full' }, { id: 'partial', name: 'Partial' }, { id: 'free', name: 'Free' }])
  let tree = render()
  // 行内只渲染 name；本用例的三个模型 name 分别是 Full / Partial / Free。
  const li = (name: string) => find(tree, node =>
    node.type === 'li' && node.children?.includes(name))

  const fullRow = li('Full')
  assert.ok(fullRow, '应有 full 模型行')
  const fullText = JSON.stringify(fullRow)
  assert.ok(fullText.includes('$15'), `Go 档应显示 $15：${fullText}`)
  assert.ok(fullText.includes('$60'), 'Plus 档应显示 $60')
  assert.ok(fullText.includes('$20'), 'Teams 档应显示 $20')

  // 只统计额度那一行的文本：模型名里的破折号不算。
  const quotaText = (row) => find(row, node => node.type === 'div' && node.children.length === 1
    && typeof node.children[0] === 'string' && node.children[0].includes('·'))?.children[0]
  const partialText = quotaText(li('Partial'))
  assert.ok(partialText.includes('$30'), `Go 档应显示 $30：${partialText}`)
  assert.equal((partialText.match(/—/g) ?? []).length, 2, `缺失档位应显示两个横杠：${partialText}`)

  const freeText = quotaText(li('Free'))
  assert.equal((freeText.match(/∞/g) ?? []).length, 3, `免费模型三档都应显示 ∞：${freeText}`)
})

test('模型列表按厂商分组，缺归属的归入「其他」并排在最后', async () => {
  const { render, dictionary } = await mountCard({
    ok: true, checkedAt: new Date().toISOString(),
    plans: ['go', 'go-plus', 'go-teams'],
    limits: {},
    vendors: { a: 'moonshotai', b: 'moonshotai', c: 'openai' },
  }, undefined, [
    { id: 'a', name: 'Kimi K3' },
    { id: 'b', name: 'Kimi K3.1 Pro' },
    { id: 'c', name: 'GPT-6 Luna' },
    { id: 'd', name: 'Mystery Model' }, // 无厂商
  ])
  const tree = render()

  // 三个分组标题：Moonshot(2)、OpenAI(1)、其他(1)
  const headers = []
  const walk = (node) => {
    if (Array.isArray(node)) { node.forEach(walk); return }
    if (typeof node !== 'object' || node === null) return
    if (typeof node.children?.[0] === 'string' && /·\s*\d+$/.test(node.children[0])) headers.push(node.children[0])
    walk(node.children)
  }
  walk(tree)

  assert.deepEqual(headers, ['Moonshot · 2', 'OpenAI · 1', `${dictionary.vendorOther} · 1`],
    `分组应按模型数降序、其他组排最后，实际 ${JSON.stringify(headers)}`)
})

test('没有厂商数据时不分组，仍平铺显示全部模型', async () => {
  const { render } = await mountCard({
    ok: true, checkedAt: new Date().toISOString(), plans: ['go', 'go-plus', 'go-teams'], limits: {},
  })
  const tree = render()
  const headers = []
  const walk = (node) => {
    if (Array.isArray(node)) { node.forEach(walk); return }
    if (typeof node !== 'object' || node === null) return
    if (typeof node.children?.[0] === 'string' && /·\s*\d+$/.test(node.children[0])) headers.push(node.children[0])
    walk(node.children)
  }
  walk(tree)
  // 没有 vendors 映射时所有模型都进「其他」，只有一个分组标题。
  assert.equal(headers.length, 1, `应只有一个分组标题，实际 ${JSON.stringify(headers)}`)
})

/**
 * 挂载会话页模型选择器的标签插槽组件。
 *
 * 与其它客户端用例共用同一份 bundle 加载路径，但只关注 `conversation.input.model.label`：
 * 断言它渲染出的额度文本、角标位置与降级行为，不涉及卡片。
 * @param options.plan - 宿主设置里保存的档位；省略表示未配置。
 * @param options.limits - 额度路由返回的 limits 映射；省略表示路由失败。
 * @param options.badge - 是否让模型带目录角标。
 * @returns 渲染器与词典。
 */
async function mountModelLabel(options: {
  plan?: string
  limits?: Record<string, Record<string, number | null>>
  /** 模型 id 到数据属性；与真实路由响应里的 traits 同形。 */
  traits?: Record<string, Record<string, boolean>>
  badge?: boolean
  provider?: string
} = {}): Promise<{
  render: (props: Record<string, unknown>) => Element
  dictionary: Record<string, string>
  slots: string[]
}> {
  let registration: { id: string; factory: (require: (name: string) => unknown) => any } | undefined
  const client = await readFile(new URL('../client.js', import.meta.url), 'utf8')
  const sandbox: Record<string, any> = {
    window: {
      innerWidth: 1280,
      innerHeight: 800,
      localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
      sessionStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
      requestAnimationFrame: (callback: () => void) => { callback(); return 1 },
      matchMedia: () => ({ matches: false }),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    },
    document: {
      documentElement: { dataset: { platform: 'darwin' } },
      body: { setAttribute: () => undefined, removeAttribute: () => undefined },
    },
    // 设置读取与额度路由都经过 fetch：按 URL 区分，其它请求一律 404。
    fetch: async (url: string) => {
      if (!url.includes('/limits')) return new Response('{}', { status: 404 })
      if (options.limits === undefined) return new Response('boom', { status: 503 })
      return new Response(JSON.stringify({
        ok: true, checkedAt: new Date().toISOString(),
        plans: ['go', 'go-plus', 'go-teams'], limits: options.limits,
        // 真实路由总会带 traits（可能是空对象）；旧宿主没有该字段时走 undefined 分支。
        ...(options.traits === undefined ? {} : { traits: options.traits }),
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    },
    Response,
    AbortController,
    setInterval,
    clearInterval,
    setTimeout,
    clearTimeout,
  }
  sandbox.window.__ModuleLoader__ = { load: (entry: typeof registration) => { registration = entry } }
  runInNewContext(client, sandbox)
  assert.ok(registration, 'client bundle 应通过 __ModuleLoader__ 注册自己')

  // 与真实 React 一致：函数组件在 createElement 时展开，hook 记在自己的槽位。
  // 不展开的话嵌套的 ModelLabel 只会留下一个未执行的函数节点，文本断言看不到内容。
  const hooks = new Map<string, { state: unknown[]; effects: { deps: unknown[]; dispose?: () => void }[] }>()
  const pending: { run: () => () => void; slot: string; index: number; deps: unknown[] }[] = []
  let cursor = 0
  let currentSlot = 'root'
  /** 取当前组件的 hook 槽位，首次出现时创建。 */
  function slotOf(name: string) {
    let slot = hooks.get(name)
    if (slot === undefined) { slot = { state: [], effects: [] }; hooks.set(name, slot) }
    return slot
  }
  const React = {
    createElement: (type: unknown, props: Record<string, any> | null, ...children: unknown[]): any => {
      if (typeof type === 'function') {
        const savedSlot = currentSlot
        const savedCursor = cursor
        currentSlot = `${savedSlot}/${(type as Function).name || 'anon'}`
        cursor = 0
        try {
          const childArgs = children.length === 0 ? undefined : children.length === 1 ? children[0] : children
          return (type as Function)({ ...(props ?? {}), children: childArgs })
        } finally {
          currentSlot = savedSlot
          cursor = savedCursor
        }
      }
      return { type, props: props ?? {}, children }
    },
    useState(initial: unknown) {
      const slot = slotOf(currentSlot)
      const index = cursor++
      if (!(index in slot.state)) slot.state[index] = typeof initial === 'function' ? (initial as () => unknown)() : initial
      return [slot.state[index], (next: any) => { slot.state[index] = typeof next === 'function' ? next(slot.state[index]) : next }]
    },
    useEffect(run: () => () => void, deps: unknown[]) {
      const slot = slotOf(currentSlot)
      const index = cursor++
      const previous = slot.effects[index]
      if (previous === undefined || deps.some((value, position) => value !== previous.deps[position])) {
        previous?.dispose?.()
        pending.push({ run, slot: currentSlot, index, deps })
      }
    },
  }
  const extension = registration!.factory(() => React)
  const components = new Map<string, (props: any) => Element>()
  const slots: string[] = []
  let dictionary: Record<string, string> = {}
  const namespaceValue: Record<string, unknown> = { apiKeyEnv: 'OPENCODE_GO_LIVE_API_KEY', showBalanceOverlay: true };
  if (options.plan !== undefined) namespaceValue.limitPlan = options.plan
  const ctx = {
    effect: (setup: () => () => void) => { setup() },
    locale: {
      register: (_ns: string, copy: { zh: Record<string, string> }) => { dictionary = copy.zh; return () => {} },
    },
    slots: {
      inject: (name: string, register: () => void) => { slots.push(name); register() },
      register: (meta: { name: string }, render: (props: any) => Element) => { components.set(meta.name, render) },
    },
    remote: {
      settings: {
        describe: async () => ({
          ok: true,
          value: { namespaces: [{ ns: 'llm-opencode-go-live', value: namespaceValue, revision: 3 }] },
        }),
      },
      session: { modelCatalog: async () => ({ ok: true, value: { groups: [], failures: [] } }) },
      credentials: { describe: async () => ({ ok: true, value: {} }) },
      $on: () => () => undefined,
    },
  }
  extension.apply(ctx)
  const component = components.get('conversation.input.model.label')
  assert.ok(component, '应注册会话页模型选择器的标签插槽')

  /** 渲染一次并结算这次渲染新注册的 effect。 */
  function render(props: Record<string, unknown>): Element {
    currentSlot = 'root'
    cursor = 0
    const t = (key: string) => dictionary[key]!
    const tree = component!({ ...props, t })
    for (const next of pending.splice(0)) {
      slotOf(next.slot).effects[next.index] = { deps: next.deps, dispose: next.run() }
    }
    return tree
  }
  return { render, dictionary: new Proxy({} as Record<string, string>, { get: (_target, key) => dictionary[String(key)] }), slots }
}

/** 收集元素树里的全部文本片段，便于断言内联内容。 */
function textOf(node: unknown): string {
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'string') return node
  if (typeof node !== 'object' || node === null) return ''
  return textOf((node as Element).children)
}

test('会话页模型选择器默认显示 Go 档额度，并在切换档位后跟随配置', async () => {
  const base = { provider: { id: 'opencode-go-live', name: 'OpenCode Go (Live)' }, resolveText: (text: unknown) => String(text) }
  const limits = { kimi: { go: 15, 'go-plus': 60, 'go-teams': 20 } }
  const mount = await mountModelLabel({ plan: undefined, limits })
  const model = { id: 'kimi', name: 'Kimi K3' }
  const tree = mount.render({ ...base, model, placement: 'option', selected: true })
  await settle()
  const settled = mount.render({ ...base, model, placement: 'option', selected: true })
  const text = textOf(settled)
  assert.ok(text.includes('Kimi K3'), `应保留模型名：${text}`)
  assert.ok(text.includes('$15'), `未配置档位时应默认 Go 档：${text}`)
  assert.equal(text.includes('$60'), false, `不应同时显示 Plus 档：${text}`)
})

test('额度缺失或档位未提供时不追加额度文本，回退为纯模型名', async () => {
  const base = { provider: { id: 'opencode-go-live', name: 'OpenCode Go (Live)' }, resolveText: (text: unknown) => String(text) }
  const mount = await mountModelLabel({ plan: 'go-plus', limits: { kimi: { go: 15 } } })
  const model = { id: 'kimi', name: 'Kimi K3' }
  mount.render({ ...base, model, placement: 'option', selected: false })
  await settle()
  const text = textOf(mount.render({ ...base, model, placement: 'option', selected: false }))
  assert.equal(text, 'Kimi K3', `该档没有额度时应回退为纯模型名：${text}`)
})

test('其他供应商的模型不追加额度，但仍渲染宿主角标', async () => {
  const base = { resolveText: (text: unknown) => String(text) }
  const mount = await mountModelLabel({ limits: { other: { go: 99 } } })
  const model = { id: 'other', name: 'Other Model', badge: { text: 'New', tone: 'info' } }
  mount.render({ ...base, provider: { id: 'deepseek-official', name: 'DeepSeek' }, model, placement: 'option', selected: false })
  await settle()
  const text = textOf(mount.render({ ...base, provider: { id: 'deepseek-official', name: 'DeepSeek' }, model, placement: 'option', selected: false }))
  assert.ok(text.includes('New'), `应保留宿主角标：${text}`)
  assert.equal(text.includes('$99'), false, `非本插件的模型不应显示额度：${text}`)
})

test('卡片上的额度档位选择写入同一 namespace 的 limitPlan 路径', async () => {
  const mount = await mountCard({
    ok: true, checkedAt: new Date().toISOString(), plans: ['go', 'go-plus', 'go-teams'], limits: {},
  })
  const tree = mount.render()
  const select = find(tree, node => node.type === 'select')
  assert.ok(select, '卡片应渲染额度档位选择框')
  // 未配置时按默认档显示，避免把缺省值渲染成空选项。
  assert.equal(select.props.value, 'go')
  // createElement 用 rest 收集子节点，三个 option 是一个数组子节点。
  const options = select.children.flat() as { props: { value: string } }[]
  assert.deepEqual(options.map(option => option.props.value), ['go', 'go-plus', 'go-teams'])
  select.props.onChange({ target: { value: 'go-teams' } })
  await settle()
  assert.ok(mount.mutations.length >= 1, '切换档位应写入设置')
  const written = mount.mutations.at(-1)
  assert.equal(written.ns, 'llm-opencode-go-live')
  assert.deepEqual(JSON.parse(JSON.stringify(written.ops)), [
    { op: 'set', path: ['limitPlan'], value: 'go-teams' },
  ])
})

test('卡片上的排序选择写入同一 namespace 的 sort 路径，并触发一次目录刷新', async () => {
  const mount = await mountCard({ ok: true, checkedAt: new Date().toISOString(), total: 1, added: [], updated: [], removed: [] })
  let tree = mount.render()
  const selects = []
  const collect = (node) => {
    if (Array.isArray(node)) { node.forEach(collect); return }
    if (typeof node !== 'object' || node === null) return
    if (node.type === 'select') selects.push(node)
    node.children?.forEach(collect)
  }
  collect(tree)
  assert.equal(selects.length, 2, '卡片应有档位与排序两个下拉框')
  const sortSelect = selects[1]
  assert.equal(sortSelect.props.value, 'name-asc', '未配置时排序应默认名称正序')
  const options = sortSelect.children.flat()
  assert.deepEqual(options.map(option => option.props.value), ['name-asc', 'name-desc', 'quota-asc', 'quota-desc'])

  sortSelect.props.onChange({ target: { value: 'quota-desc' } })
  await settle()
  await settle()
  const written = mount.mutations.at(-1)
  assert.equal(written.ns, 'llm-opencode-go-live')
  assert.deepEqual(JSON.parse(JSON.stringify(written.ops)), [{ op: 'set', path: ['sort'], value: 'quota-desc' }])
  // 排序在宿主侧的快照上完成，写完必须主动刷新一次才能立刻看到新顺序。
  assert.deepEqual(mount.calls.filter(call => call.url === '/api/opencode-go-live/refresh'),
    [{ url: '/api/opencode-go-live/refresh', method: 'POST' }])
  tree = mount.render()
  assert.equal(mount.mutations.length, 1, '一次切换只写一次配置')
})



test('模型行标签共享一份额度：一次打开菜单只发一次请求，且重开时首个渲染帧即带额度', async () => {
  let registration: { id: string; factory: (require: (name: string) => unknown) => any } | undefined
  const client = await readFile(new URL('../client.js', import.meta.url), 'utf8')

  // 统计额度路由的请求次数：这是本用例的核心断言。
  let limitsCalls = 0
  let settingsCalls = 0
  // 配置里档位是 go-plus，额度必须包含这一档，否则界面按「该档无数据」降级为纯模型名。
  const limitsBody = JSON.stringify({
    ok: true,
    checkedAt: new Date(0).toISOString(),
    plans: ['go', 'go-plus', 'go-teams'],
    limits: { 'model-0': { go: 15, 'go-plus': 60, 'go-teams': 20 } },
    vendors: {},
  })
  const sandbox: Record<string, any> = {
    window: {
      innerWidth: 1280, innerHeight: 800,
      localStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
      sessionStorage: { getItem: () => null, setItem: () => undefined, removeItem: () => undefined },
      requestAnimationFrame: (callback: () => void) => { callback(); return 1 },
      matchMedia: () => ({ matches: false }),
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    },
    document: {
      documentElement: { dataset: { platform: 'darwin' } },
      body: { setAttribute: () => undefined, removeAttribute: () => undefined },
    },
    fetch: async (url: string) => {
      if (String(url).includes('/limits')) {
        limitsCalls += 1
        return new Response(limitsBody, { status: 200, headers: { 'content-type': 'application/json' } })
      }
      return new Response('{}', { status: 200 })
    },
    Response, AbortController, setInterval, clearInterval, setTimeout, clearTimeout,
  }
  sandbox.window.__ModuleLoader__ = { load: (entry: typeof registration) => { registration = entry } }
  runInNewContext(client, sandbox)

  const hooks = new Map<string, { state: unknown[]; effects: { deps: unknown[]; dispose?: () => void }[] }>()
  const pending: { run: () => () => void; slot: string; index: number; deps: unknown[] }[] = []
  let cursor = 0
  let currentSlot = 'root'
  /** 取当前组件的 hook 槽位。 */
  function slotOf(name: string) {
    let slot = hooks.get(name)
    if (slot === undefined) { slot = { state: [], effects: [] }; hooks.set(name, slot) }
    return slot
  }
  const React = {
    createElement: (type: unknown, props: Record<string, any> | null, ...children: unknown[]): any => {
      if (typeof type === 'function') {
        const savedSlot = currentSlot
        const savedCursor = cursor
        currentSlot = `${savedSlot}/${(type as Function).name || 'anon'}`
        cursor = 0
        try {
          const childArgs = children.length === 0 ? undefined : children.length === 1 ? children[0] : children
          return (type as Function)({ ...(props ?? {}), children: childArgs })
        } finally {
          currentSlot = savedSlot
          cursor = savedCursor
        }
      }
      return { type, props: props ?? {}, children }
    },
    useState(initial: unknown) {
      const slot = slotOf(currentSlot)
      const index = cursor++
      if (!(index in slot.state)) slot.state[index] = typeof initial === 'function' ? (initial as () => unknown)() : initial
      return [slot.state[index], (next: any) => { slot.state[index] = typeof next === 'function' ? next(slot.state[index]) : next }]
    },
    useEffect(run: () => () => void, deps: unknown[]) {
      const slot = slotOf(currentSlot)
      const index = cursor++
      const previous = slot.effects[index]
      if (previous === undefined || deps.some((value, position) => value !== previous.deps[position])) {
        previous?.dispose?.()
        pending.push({ run, slot: currentSlot, index, deps })
      }
    },
  }
  const extension = registration!.factory(() => React)
  const components = new Map<string, (props: any) => Element>()
  let dictionary: Record<string, string> = {}
  const listeners = new Map<string, ((...args: any[]) => void)[]>()
  const ctx = {
    effect: (setup: () => () => void) => { setup() },
    locale: { register: (_ns: string, copy: { zh: Record<string, string> }) => { dictionary = copy.zh; return () => {} } },
    slots: {
      inject: (_name: string, register: () => void) => { register() },
      register: (meta: { name: string }, render: (props: any) => Element) => { components.set(meta.name, render) },
    },
    remote: {
      settings: {
        describe: async () => {
          settingsCalls += 1
          return { ok: true, value: { namespaces: [{ ns: 'llm-opencode-go-live', value: { apiKeyEnv: 'K', limitPlan: 'go-plus' }, revision: 2 }] } }
        },
      },
      session: { modelCatalog: async () => ({ ok: true, value: { groups: [], failures: [] } }) },
      credentials: { describe: async () => ({ ok: true, value: {} }) },
      $on: (event: string, callback: (...args: any[]) => void) => {
        listeners.set(event, [...listeners.get(event) ?? [], callback])
        return () => { listeners.set(event, (listeners.get(event) ?? []).filter(item => item !== callback)) }
      },
    },
  }
  extension.apply(ctx)
  // 插件加载时预取一次：这让首次打开菜单就有数据。
  await settle()
  assert.equal(limitsCalls, 1, '插件加载应预取一次额度')
  assert.equal(settingsCalls, 1, '预取同时读取一次档位')

  const label = components.get('conversation.input.model.label')!
  assert.ok(label, '应注册模型标签插槽')
  const props = (id: string) => ({
    provider: { id: 'opencode-go-live', name: 'OpenCode Go (Live)' },
    model: { id, name: `Model ${id}` },
    placement: 'option', selected: false,
    resolveText: (text: unknown) => String(text),
    t: (key: string) => dictionary[key],
  })
  /** 渲染一个模型行；宿主每行都是独立组件实例。 */
  function renderRow(id: string): Element {
    currentSlot = 'root'
    cursor = 0
    const tree = label(props(id))
    for (const next of pending.splice(0)) slotOf(next.slot).effects[next.index] = { deps: next.deps, dispose: next.run() }
    return tree
  }
  /** 收集全部文本。 */
  function textOf(node: unknown): string {
    if (Array.isArray(node)) return node.map(textOf).join('')
    if (typeof node === 'string') return node
    if (typeof node !== 'object' || node === null) return ''
    return textOf((node as Element).children)
  }

  // 一次菜单打开 = 36 个行实例重新挂载。修复前这里会是 36 次请求且首帧无额度。
  const rows = Array.from({ length: 36 }, (_, index) => renderRow(`model-${index}`))
  await settle()
  assert.equal(limitsCalls, 1, '36 个模型行只应共享一次额度读取')
  // 首帧即可见额度：数据来自模块级 store，不在组件局部 state 里等待。
  // 档位来自配置（go-plus），因此额度取该档：同时验证共享读取没有丢掉档位。
  assert.ok(textOf(renderRow('model-0')).includes('$60'), '首个渲染帧就应带额度')
  assert.ok(textOf(rows[0]).includes('$60'), '首次挂载已有预取数据，不应先渲染无额度')

  // 菜单关闭再打开：宿主卸载整个子树后重新挂载，不应再发请求。
  const before = limitsCalls
  for (let index = 0; index < 36; index += 1) renderRow(`model-${index}`)
  await settle()
  assert.equal(limitsCalls, before, '重开菜单不应重复请求')
  // 且首个渲染帧直接带额度，不会先闪一次默认列表。
  assert.ok(textOf(renderRow('model-0')).includes('$60'), '重开时首帧应带额度')
})



test('会话页模型行只显示图标，不放悬浮文案', async () => {
  const base = { provider: { id: 'opencode-go-live', name: 'OpenCode Go (Live)' }, resolveText: (text: unknown) => String(text) }
  const mount = await mountModelLabel({
    limits: { muse: { go: 60 } },
    traits: { muse: { training: true, zdr: false, limitedRegions: true } },
  })
  const model = { id: 'muse', name: 'Muse Spark 1.3' }
  mount.render({ ...base, model, placement: 'option', selected: false })
  await settle()
  const tree = mount.render({ ...base, model, placement: 'option', selected: false })
  const marker = find(tree, node => node.props['data-opencode-go-live-trait'] === 'region-limited')
  assert.ok(marker, '应有区域受限图标')
  // 视觉上只是一个图标：不平铺文字，也不挂原生 title。
  assert.equal(textOf(marker), '', '图标不应包含可见文字')
  assert.ok(find(marker, node => node.type === 'svg'), '应是一个 SVG 图标')
  assert.equal(marker.props.title, undefined, '宿主容器内的行不挂悬浮说明')
  // 图标颜色继承父级，与宿主其它图标同一套主题色。
  assert.equal(marker.props.style.color, 'inherit')
  // 默认箭头光标：help 光标在部分平台显示为问号。
  assert.equal(marker.props.style.cursor, 'default')
})

test('trigger 位置同样显示图标，不显示文字', async () => {
  const base = { provider: { id: 'opencode-go-live', name: 'OpenCode Go (Live)' }, resolveText: (text: unknown) => String(text) }
  const mount = await mountModelLabel({
    limits: { muse: { go: 60 } },
    traits: { muse: { training: true, zdr: false, limitedRegions: true } },
  })
  const model = { id: 'muse', name: 'Muse Spark 1.3' }
  mount.render({ ...base, model, placement: 'trigger', selected: true })
  await settle()
  const tree = mount.render({ ...base, model, placement: 'trigger', selected: true })
  const marker = find(tree, node => node.props['data-opencode-go-live-trait'] === 'region-limited')
  assert.ok(marker, 'trigger 也应显示图标')
  assert.equal(textOf(marker), '', 'trigger 的标识不应有文字')
})

test('只有区域受限才显示图标，训练与保留不单独出标识', async () => {
  const base = { provider: { id: 'opencode-go-live', name: 'OpenCode Go (Live)' }, resolveText: (text: unknown) => String(text) }
  // 训练与保留有值但区域不受限：不应有任何图标。
  const mount = await mountModelLabel({
    limits: { muse: { go: 60 } },
    traits: { muse: { training: true, zdr: false, limitedRegions: false } },
  })
  const model = { id: 'muse', name: 'Muse Spark 1.3' }
  mount.render({ ...base, model, placement: 'option', selected: false })
  await settle()
  const tree = mount.render({ ...base, model, placement: 'option', selected: false })
  assert.equal(find(tree, node => node.props['data-opencode-go-live-trait'] !== undefined), undefined,
    '区域不受限时不应显示图标')
  assert.equal(textOf(tree), 'Muse Spark 1.3$60/月')
})

test('没有限制的模型不显示任何标识', async () => {
  const base = { provider: { id: 'opencode-go-live', name: 'OpenCode Go (Live)' }, resolveText: (text: unknown) => String(text) }
  const mount = await mountModelLabel({
    limits: { kimi: { go: 60 } },
    traits: { kimi: { training: false, zdr: true, limitedRegions: false } },
  })
  const model = { id: 'kimi', name: 'Kimi K3' }
  mount.render({ ...base, model, placement: 'option', selected: false })
  await settle()
  const tree = mount.render({ ...base, model, placement: 'option', selected: false })
  // 三个属性明确为「无」时一个标识都不该出现。
  assert.equal(find(tree, node => node.props['data-opencode-go-live-trait'] !== undefined), undefined)
  assert.equal(textOf(tree), 'Kimi K3$60/月')
})

test('旧宿主不返回 traits 时不渲染标识，也不报错', async () => {
  const base = { provider: { id: 'opencode-go-live', name: 'OpenCode Go (Live)' }, resolveText: (text: unknown) => String(text) }
  // traits 省略：模拟未升级的宿主。
  const mount = await mountModelLabel({ limits: { kimi: { go: 60 } } })
  const model = { id: 'kimi', name: 'Kimi K3' }
  mount.render({ ...base, model, placement: 'option', selected: false })
  await settle()
  const tree = mount.render({ ...base, model, placement: 'option', selected: false })
  assert.equal(find(tree, node => node.props['data-opencode-go-live-trait'] !== undefined), undefined)
  assert.ok(textOf(tree).includes('$60'), '额度仍应正常显示')
})



test('Models 卡片列表的受限图标悬停 0.5 秒才显示说明', async () => {
  // 以受控时钟验证延迟：原生 title 的延迟不可调，所以这里必须是自绘气泡。
  const realSetTimeout = globalThis.setTimeout
  const realClearTimeout = globalThis.clearTimeout
  let now = 0
  const timers = new Map<number, { callback: () => void; due: number }>()
  let nextId = 1
  ;(globalThis as any).setTimeout = (callback: () => void, delay = 0) => {
    const id = nextId++
    timers.set(id, { callback, due: now + delay })
    return id as unknown as ReturnType<typeof setTimeout>
  }
  ;(globalThis as any).clearTimeout = (id: number) => { timers.delete(id) }
  /** 推进时钟并执行到期回调。 */
  const advance = (ms: number) => {
    now += ms
    for (const [id, timer] of [...timers]) {
      if (timer.due > now) continue
      timers.delete(id)
      timer.callback()
    }
  }
  try {
    const { render, dictionary } = await mountCard({
      ok: true, checkedAt: new Date().toISOString(),
      plans: ['go', 'go-plus', 'go-teams'],
      limits: { muse: { go: 60 } },
      traits: { muse: { training: true, zdr: false, limitedRegions: true } },
      vendors: {},
    }, undefined, [{ id: 'muse', name: 'Muse Spark 1.3' }])
    const tree = render()
    const marker = find(tree, node => node.props['data-opencode-go-live-trait'] === 'region-limited')
    assert.ok(marker, '卡片列表应显示受限图标')
    assert.equal(marker.props.style.color, 'inherit', '图标颜色继承父级主题色')
    assert.equal(marker.props.style.cursor, 'default', '不应使用 help 光标（部分平台显示问号）')

    // 悬停：0.5 秒之前不出现提示。
    const wrap = find(tree, node => typeof node.props.onMouseEnter === 'function'
      && find(node, child => child.props['data-opencode-go-live-trait'] === 'region-limited') !== undefined)
    assert.ok(wrap, '图标外层应挂悬停处理')
    wrap.props.onMouseEnter()
    advance(499)
    assert.equal(find(render(), node => node.props['data-opencode-go-live-overlay'] === 'trait-tooltip'), undefined,
      '不足 0.5 秒不应显示说明')

    // 满 0.5 秒后出现，且含全部合规信息。
    advance(1)
    const tip = find(render(), node => node.props['data-opencode-go-live-overlay'] === 'trait-tooltip')
    assert.ok(tip, '悬停满 0.5 秒应显示说明')
    assert.ok(textOf(tip).includes(dictionary.regionLimitedHint), '应含区域受限说明')
    assert.ok(textOf(tip).includes(dictionary.traitTrainingHint), '应含训练说明')
    assert.ok(textOf(tip).includes(dictionary.traitNoZdrHint), '应含保留说明')

    // 移出立即隐藏。
    wrap.props.onMouseLeave()
    assert.equal(find(render(), node => node.props['data-opencode-go-live-overlay'] === 'trait-tooltip'), undefined,
      '移出应立即隐藏')
  } finally {
    ;(globalThis as any).setTimeout = realSetTimeout
    ;(globalThis as any).clearTimeout = realClearTimeout
  }
})



test('卡片列表的说明气泡用 fixed 定位，避免被滚动容器裁剪', async () => {
  const realSetTimeout = globalThis.setTimeout
  const realClearTimeout = globalThis.clearTimeout
  let now = 0
  const timers = new Map<number, { callback: () => void; due: number }>()
  let nextId = 1
  ;(globalThis as any).setTimeout = (callback: () => void, delay = 0) => {
    const id = nextId++
    timers.set(id, { callback, due: now + delay })
    return id as unknown as ReturnType<typeof setTimeout>
  }
  ;(globalThis as any).clearTimeout = (id: number) => { timers.delete(id) }
  /** 推进时钟并执行到期回调。 */
  const advance = (ms: number) => {
    now += ms
    for (const [id, timer] of [...timers]) {
      if (timer.due > now) continue
      timers.delete(id)
      timer.callback()
    }
  }
  try {
    const { render } = await mountCard({
      ok: true, checkedAt: new Date().toISOString(),
      plans: ['go', 'go-plus', 'go-teams'],
      limits: { muse: { go: 60 } },
      traits: { muse: { limitedRegions: true } },
      vendors: {},
    }, undefined, [{ id: 'muse', name: 'Muse Spark 1.3' }])
    const tree = render()
    const wrap = find(tree, node => typeof node.props.onMouseEnter === 'function'
      && find(node, child => child.props['data-opencode-go-live-trait'] === 'region-limited') !== undefined)
    assert.ok(wrap, '图标外层应挂悬停处理')

    // 模拟真实布局：图标位于列表中部。
    wrap.props.onMouseEnter({
      currentTarget: { getBoundingClientRect: () => ({ top: 100, bottom: 112, left: 200, right: 212 }) },
    })
    advance(500)
    const tip = find(render(), node => node.props['data-opencode-go-live-overlay'] === 'trait-tooltip')
    assert.ok(tip, '悬停满 0.5 秒应显示说明')
    // 列表是 overflow:auto 的滚动容器，行内 absolute 会被裁掉，必须 fixed。
    assert.equal(tip.props.style.position, 'fixed', '气泡应使用 fixed 定位')
    // 背景必须用宿主 tooltip 专用色：bg-layer-3 与卡片同色，气泡会像没有背景。
    assert.equal(tip.props.style.background, 'var(--dsw-alias-tooltip-bg)', '气泡应使用不透明的 tooltip 背景')
    assert.equal(tip.props.style.color, 'var(--dsw-alias-tooltip-label)', '气泡文字用 tooltip 前景色')
    assert.equal(tip.props.style.top, 118, '气泡应贴在图标下方 6px')
    assert.equal(tip.props.style.left, 200, '气泡应左对齐图标')
  } finally {
    ;(globalThis as any).setTimeout = realSetTimeout
    ;(globalThis as any).clearTimeout = realClearTimeout
  }
})

test('拿不到图标位置时退回行内定位，不崩溃', async () => {
  const realSetTimeout = globalThis.setTimeout
  const realClearTimeout = globalThis.clearTimeout
  let now = 0
  const timers = new Map<number, { callback: () => void; due: number }>()
  let nextId = 1
  ;(globalThis as any).setTimeout = (callback: () => void, delay = 0) => {
    const id = nextId++
    timers.set(id, { callback, due: now + delay })
    return id as unknown as ReturnType<typeof setTimeout>
  }
  ;(globalThis as any).clearTimeout = (id: number) => { timers.delete(id) }
  const advance = (ms: number) => {
    now += ms
    for (const [id, timer] of [...timers]) {
      if (timer.due > now) continue
      timers.delete(id)
      timer.callback()
    }
  }
  try {
    const { render } = await mountCard({
      ok: true, checkedAt: new Date().toISOString(),
      plans: ['go', 'go-plus', 'go-teams'],
      limits: { muse: { go: 60 } },
      traits: { muse: { limitedRegions: true } },
      vendors: {},
    }, undefined, [{ id: 'muse', name: 'Muse Spark 1.3' }])
    const tree = render()
    const wrap = find(tree, node => typeof node.props.onMouseEnter === 'function'
      && find(node, child => child.props['data-opencode-go-live-trait'] === 'region-limited') !== undefined)
    // 无布局环境：事件里没有 currentTarget。
    wrap.props.onMouseEnter({})
    advance(500)
    const tip = find(render(), node => node.props['data-opencode-go-live-overlay'] === 'trait-tooltip')
    assert.ok(tip, '仍应显示说明')
    assert.equal(tip.props.style.position, 'absolute', '无位置信息时退回行内定位')
  } finally {
    ;(globalThis as any).setTimeout = realSetTimeout
    ;(globalThis as any).clearTimeout = realClearTimeout
  }
})

