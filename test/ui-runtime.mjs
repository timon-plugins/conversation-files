// A small stateful React double (useState, useRef, useEffect, re-render on change,
// unmount) and a loader for the real browser half, to drive the plugin's UI as a
// person would. Approach taken from mission-tags' settings-popover.test.mjs.
// Kit components stay plain strings: the tree keeps them as host nodes with their
// props, so a test can see what is drawn inside what.
import { mkdtempSync, mkdirSync, cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

export const KIT = [
  'Tile', 'Button', 'Input', 'MessageActionButton', 'AnchoredPopover',
  'Dialog', 'DialogPortal', 'DialogOverlay', 'DialogContent', 'DialogHeader', 'DialogFooter', 'DialogTitle', 'DialogDescription',
  'DropdownMenu', 'DropdownMenuTrigger', 'DropdownMenuContent', 'DropdownMenuItem',
  'Select', 'SelectTrigger', 'SelectContent', 'SelectItem',
  'TooltipProvider', 'Tooltip', 'TooltipTrigger', 'TooltipContent',
]
/** Kit parts that render into a portal of their own: never under an AnchoredPopover (mission-tags D19). */
export const PORTALS = new Set(['AnchoredPopover', 'Dialog', 'DialogPortal', 'DialogContent', 'DropdownMenu', 'DropdownMenuContent', 'Select', 'SelectContent', 'Tooltip', 'TooltipContent'])

export function createRuntime() {
  const instances = new Map()
  let current = null
  let hook = 0
  let dirty = false
  let effects = []
  let visited = new Set()
  let rootElement = null
  let tree = null

  const slot = (init) => {
    const i = hook++
    if (!(i in current.hooks)) current.hooks[i] = init()
    return current.hooks[i]
  }
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    Fragment: 'fragment',
    useState(init) {
      const inst = current
      const s = slot(() => ({ value: typeof init === 'function' ? init() : init }))
      const set = (v) => {
        if (instances.get(inst.key) !== inst) return // unmounted: a no-op, as in React 18
        const next = typeof v === 'function' ? v(s.value) : v
        if (!Object.is(next, s.value)) {
          s.value = next
          dirty = true
        }
      }
      return [s.value, set]
    },
    useRef: (v) => slot(() => ({ current: v })),
    useEffect(fn, deps) {
      const s = slot(() => ({ deps: undefined, cleanup: null, fresh: true }))
      const changed = s.fresh || !deps || deps.some((d, j) => !Object.is(d, s.deps[j]))
      s.fresh = false
      if (!changed) return
      s.deps = deps
      effects.push(() => {
        if (typeof s.cleanup === 'function') s.cleanup()
        s.cleanup = fn()
      })
    },
  }

  const isElement = (v) => v && typeof v === 'object' && 'type' in v && 'props' in v
  function walk(node, path, parent, out) {
    if (Array.isArray(node)) {
      node.forEach((n, i) => walk(n, `${path}.${n?.props?.key ?? i}`, parent, out))
      return out
    }
    if (node === null || node === undefined || node === false || node === true) return out
    if (!isElement(node)) {
      out.push(String(node))
      return out
    }
    if (typeof node.type === 'function') {
      const key = `${path}:${node.type.name}`
      let inst = instances.get(key)
      if (!inst) instances.set(key, (inst = { key, hooks: [] }))
      visited.add(key)
      const saved = [current, hook]
      current = inst
      hook = 0
      const rendered = node.type({ ...node.props, children: node.children })
      ;[current, hook] = saved
      return walk(rendered, `${key}>`, parent, out)
    }
    const host = { type: node.type, props: node.props, parent, children: [] }
    out.push(host)
    for (const [name, value] of Object.entries(node.props)) {
      if (isElement(value) || (Array.isArray(value) && value.some(isElement))) walk(value, `${path}@${name}`, host, host.children)
    }
    // A closed AnchoredPopover or Dialog draws nothing: its content unmounts, as in Timon.
    const closed = (node.type === 'AnchoredPopover' || node.type === 'Dialog') && !node.props.open
    if (!closed) walk(node.children, `${path}/`, host, host.children)
    return out
  }
  function renderOnce() {
    visited = new Set()
    effects = []
    dirty = false
    tree = { type: 'root', props: {}, parent: null, children: [] }
    walk(rootElement, 'r', tree, tree.children)
    for (const [key, inst] of instances) {
      if (visited.has(key)) continue
      for (const h of inst.hooks) if (typeof h?.cleanup === 'function') h.cleanup()
      instances.delete(key)
    }
    for (const run of effects) run()
  }
  function rerender() {
    let n = 0
    do {
      renderOnce()
      if (++n > 30) throw new Error('render loop')
    } while (dirty)
    return tree
  }
  return {
    React,
    mount(element) {
      rootElement = element
      return rerender()
    },
    unmount() {
      rootElement = null
      return rerender()
    },
    rerender,
    get tree() {
      return tree
    },
    async flush(ms = 0) {
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, i === 0 ? ms : 0))
      return rerender()
    },
  }
}

// ---------------------------------------------------------------- tree helpers

export function* hosts(node) {
  if (!node || typeof node !== 'object') return
  yield node
  for (const c of node.children) yield* hosts(c)
}
export const textOf = (node) => (typeof node === 'string' ? node : node.children.map(textOf).join(''))
export const find = (node, pred) => [...hosts(node)].filter((x) => typeof x === 'object' && pred(x))
export const byType = (node, type) => find(node, (x) => x.type === type)
export const byLabel = (node, label) => find(node, (x) => x.props['aria-label'] === label || x.props.label === label)
export const ancestors = (node) => {
  const out = []
  for (let p = node.parent; p; p = p.parent) out.push(p)
  return out
}

// ---------------------------------------------------------------- loading the client

/**
 * Imports `rel` (src/client.js or lib/client.js) over the runtime's React and
 * a `@timon/ui` double whose hooks read `globalThis.__cf*`.
 */
export async function loadClient(rel, runtime) {
  const dir = mkdtempSync(join(tmpdir(), 'conversation-files-ui-'))
  try {
    const stubs = {
      react: 'export default globalThis.__cfReact',
      '@timon/ui': `
${KIT.map((name) => `export const ${name} = '${name}'`).join('\n')}
export const createTranslator = () => (key, values) => values ? key + JSON.stringify(values) : key
export const formatRelativeTime = () => '3 min'
export const useChatMessage = () => globalThis.__cfMessage ?? null
export const useIslandContent = () => globalThis.__cfIsland
export const openInIsland = (content, opts) => globalThis.__cfOpen ? globalThis.__cfOpen(content, opts) : true
export const uiDocumentUrl = (id) => '/api/ui/ui-documents/' + id + '/document'`,
    }
    const urls = {}
    for (const [name, code] of Object.entries(stubs)) {
      const file = join(dir, `stub-${name.replace(/\W/g, '_')}.mjs`)
      writeFileSync(file, code)
      urls[name] = pathToFileURL(file).href
    }
    for (const sub of ['src', 'locales', 'lib']) mkdirSync(join(dir, sub), { recursive: true })
    cpSync(join(root, 'locales'), join(dir, 'locales'), { recursive: true })
    cpSync(join(root, 'src/logic.js'), join(dir, 'src/logic.js'))
    const out = join(dir, rel)
    const source = readFileSync(join(root, rel), 'utf8').replace(/from '(react|@timon\/[a-z]+)'/g, (_, m) => `from '${urls[m] ?? 'data:text/javascript,export default {}'}'`)
    writeFileSync(out, source)
    globalThis.__cfReact = runtime.React
    return await import(pathToFileURL(out).href)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
