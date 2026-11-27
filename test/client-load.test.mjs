// Loads the real browser half (source and built bundle) with stand-ins for the host
// modules, runs apply() and renders what it registers. Approach taken from the
// mission-tags plugin, whose 2026-11-24 regression (a component used but never
// defined) only showed in the browser: here it fails in `node --test`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, cpSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

// Kit components are plain strings here, so the test renderer walks through them.
const KIT = ['Tile', 'Button', 'Input', 'MessageActionButton', 'AnchoredPopover', 'TooltipProvider', 'Tooltip', 'TooltipTrigger', 'TooltipContent', 'Dialog', 'DialogContent', 'DialogHeader', 'DialogTitle']

const STUBS = {
  react: `
const createElement = (type, props, ...children) => ({ type, props: props ?? {}, children })
const useState = (v) => {
  const init = typeof v === 'function' ? v() : v
  return [globalThis.__cfSeed ? globalThis.__cfSeed(init) : init, () => {}]
}
const useEffect = (fn) => { globalThis.__cfEffects?.push(fn) }
export default { createElement, Fragment: 'fragment', useState, useEffect, useRef: (v) => ({ current: v }) }`,
  '@timon/ui': `
${KIT.map((name) => `export const ${name} = '${name}'`).join('\n')}
export const createTranslator = () => (key, values) => values ? key + JSON.stringify(values) : key
export const formatRelativeTime = () => '3 min'
export const useChatMessage = () => globalThis.__cfMessage ?? null
export const openInIsland = () => true
export const useIslandContent = () => globalThis.__cfIsland ?? { params: null, setTitle: () => {} }
export const uiDocumentUrl = (id) => '/api/ui/ui-documents/' + id + '/document'`,
  '@timon/api': 'export default {}',
  '@timon/navigate': 'export const navigate = () => {}',
}

function stubDir(dir) {
  const urls = {}
  for (const [name, code] of Object.entries(STUBS)) {
    const file = join(dir, `stub-${name.replace(/\W/g, '_')}.mjs`)
    writeFileSync(file, code)
    urls[name] = pathToFileURL(file).href
  }
  return urls
}

const rewrite = (source, urls) =>
  source.replace(/from '(react|@timon\/[a-z]+)'/g, (_, m) => `from '${urls[m] ?? 'data:text/javascript,export default {}'}'`)

async function load(rel) {
  const dir = mkdtempSync(join(tmpdir(), 'conversation-files-load-'))
  try {
    const urls = stubDir(dir)
    for (const sub of ['src', 'locales', 'lib']) mkdirSync(join(dir, sub), { recursive: true })
    cpSync(join(root, 'locales'), join(dir, 'locales'), { recursive: true })
    cpSync(join(root, 'src/logic.js'), join(dir, 'src/logic.js'))
    const out = join(dir, rel)
    writeFileSync(out, rewrite(readFileSync(join(root, rel), 'utf8'), urls))
    return await import(pathToFileURL(out).href)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function runApply(mod, api = async () => ({ ok: true, status: 200, json: async () => ({ documents: [] }) })) {
  const calls = []
  const subscriptions = []
  const ctx = {
    id: 'conversation-files',
    api,
    navigate: () => {},
    realtime: { subscribe: (topic, fn) => (subscriptions.push({ topic, fn }), () => {}) },
    slots: { register: (entry, component) => (calls.push({ entry, component }), () => {}) },
  }
  assert.equal(typeof mod.apply, 'function', 'client exports apply')
  const dispose = mod.apply(ctx)
  return { calls, dispose, subscriptions }
}

function render(node, seen = { hosts: new Set(), labels: new Set(), count: 0 }) {
  if (Array.isArray(node)) {
    for (const n of node) render(n, seen)
    return seen
  }
  if (!node || typeof node !== 'object' || !('type' in node)) return seen
  seen.count++
  if (typeof node.type === 'function') return render(node.type({ ...node.props, children: node.children }), seen)
  seen.hosts.add(node.type)
  if (typeof node.props.label === 'string') seen.labels.add(node.props.label)
  if (typeof node.props.title === 'string') seen.labels.add(node.props.title)
  for (const value of Object.values(node.props)) render(value, seen)
  return render(node.children, seen)
}

for (const rel of ['lib/client.js', 'src/client.js']) {
  test(`${rel} registers the widget, the chat button and the island, and listens for changes`, async () => {
    const { calls, dispose, subscriptions } = runApply(await load(rel))
    assert.deepEqual(calls.map((c) => c.entry.slot), ['cockpit.widget', 'chat.message.action', 'island.content'])
    for (const c of calls) assert.equal(typeof c.component, 'function')
    assert.equal(calls[0].entry.widget.title, 'widget.title')
    const island = calls[2].entry
    assert.equal(island.key, 'document')
    assert.equal(island.island.title, 'island.title')
    assert.equal(island.island.singletonBy, 'id')
    assert.deepEqual(island.island.params, { id: { type: 'string', required: true, maxLength: 36, description: island.island.params.id.description } })
    assert.equal(island.island.minWidth, 320)
    assert.equal(island.island.minHeight, 240)
    assert.deepEqual(subscriptions.map((s) => s.topic), ['documents.changed'])
    assert.equal(typeof dispose, 'function')
    dispose()
  })

  test(`${rel} renders the widget while it loads`, async () => {
    const { calls } = runApply(await load(rel))
    const seen = render({ type: calls[0].component, props: { handle: { type: 'span', props: {}, children: [] } }, children: [] })
    assert.ok(seen.hosts.has('Tile'))
    assert.ok(seen.labels.has('widget.title'))
    assert.ok(seen.labels.has('widget.refresh'), 'a refresh button in the header')
  })

  test(`${rel} chat button: agent messages only, hidden without files, count otherwise`, async () => {
    const { calls } = runApply(await load(rel))
    const button = calls[1].component
    try {
      globalThis.__cfMessage = { role: 'user', missionId: 'm1' }
      assert.equal(button(), null, 'no button under the user’s own messages')
      globalThis.__cfMessage = { role: 'agent', missionId: 'm1' }
      assert.equal(button(), null, 'nothing while the list is unknown or empty')
      const docs = [{ id: 'a', created_at: 2 }, { id: 'b', created_at: 1 }]
      // Seeds the list only (the button's first state), not the window or the error.
      let first = true
      globalThis.__cfSeed = (init) => (init === null && first ? ((first = false), docs) : init)
      const seen = render({ type: button, props: {}, children: [] })
      assert.ok(seen.hosts.has('MessageActionButton'))
      assert.ok(seen.labels.has('chat.files{"count":2}'))
    } finally {
      delete globalThis.__cfMessage
      delete globalThis.__cfSeed
    }
  })

  test(`${rel} one request per mission however many buttons, refreshed on a signal`, async () => {
    const asked = []
    const api = async (path) => (asked.push(path), { ok: true, status: 200, json: async () => ({ documents: [{ id: 'x', created_at: 1 }] }) })
    const mod = await load(rel)
    const { calls, subscriptions } = runApply(mod, api)
    globalThis.__cfEffects = []
    try {
      globalThis.__cfMessage = { role: 'agent', missionId: 'm-1' }
      // Three agent messages of one conversation.
      for (let i = 0; i < 3; i++) calls[1].component()
      for (const fn of globalThis.__cfEffects) fn()
      await new Promise((r) => setTimeout(r, 0))
      assert.deepEqual(asked, ['documents?mission=m-1'])
      // A change on that mission reloads it (after the debounce); one on an unseen mission does not.
      subscriptions[0].fn({ missionId: 'm-1' })
      subscriptions[0].fn({ missionId: 'm-other' })
      await new Promise((r) => setTimeout(r, 0))
      assert.deepEqual(asked, ['documents?mission=m-1'], 'nothing before the debounce')
      await new Promise((r) => setTimeout(r, mod.DEBOUNCE_MS + 50))
      assert.deepEqual(asked, ['documents?mission=m-1', 'documents?mission=m-1'])
    } finally {
      delete globalThis.__cfMessage
      delete globalThis.__cfEffects
    }
  })
}
