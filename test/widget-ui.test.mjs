// Phase C, driven as a person would: the "Recent files" cockpit widget. It
// reuses the rows, the island opener, the window fallback and the downloader of
// phase B; its own parts are the grouping, the search, the link to the
// conversation and the live reload.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRuntime, loadClient, PORTALS, find, byType, byLabel, ancestors, textOf, hosts } from './ui-runtime.mjs'

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ok = (body) => ({ ok: true, status: 200, json: async () => body })

const doc = (n, created_at, mission_id, mission_title, title, name, ext, extra = {}) => ({
  id: uuid(n), title, name, ext, status: 'shown', expired: false, created_at, updated_at: created_at,
  origin: { kind: 'agent', id: 'acme.coder' }, mission_id, mission_title, ...extra,
})
const RECENT = [
  doc(1, 1000, 'm1', 'Write the test plan', 'supertest.md — plan de test', 'supertest.md', 'md'),
  doc(2, 3000, 'm2', 'Weekly report', 'rapport — synthèse de la semaine', 'rapport.html', 'html', { status: 'pending', expired: true }),
  doc(3, 2000, 'm1', 'Write the test plan', 'données.csv — export', 'données.csv', 'csv'),
  doc(4, 500, 'm3', null, 'notes.txt — misc', 'notes.txt', 'txt'),
]

async function setupWidget(rel, { documents = RECENT } = {}) {
  const rt = createRuntime()
  const mod = await loadClient(rel, rt)
  const requests = []
  const subscriptions = []
  const registered = []
  const navigated = []
  const state = { documents, fail: false }
  const ctx = {
    id: 'conversation-files',
    api: async (path) => {
      requests.push(path)
      if (state.fail) return { ok: false, status: 500, json: async () => ({ code: 'internal' }) }
      if (path === 'recent') return ok({ documents: state.documents })
      const m = /^documents\/(.+)$/.exec(path)
      const d = m && state.documents.find((x) => x.id === decodeURIComponent(m[1]))
      if (d) return ok({ document: d })
      return { ok: false, status: 404, json: async () => ({ code: 'not_found' }) }
    },
    navigate: (href) => navigated.push(href),
    realtime: { subscribe: (topic, fn) => (subscriptions.push({ topic, fn }), () => {}) },
    slots: { register: (entry, component) => (registered.push({ entry, component }), () => {}) },
  }
  const dispose = mod.apply(ctx)
  const widget = registered.find((r) => r.entry.slot === 'cockpit.widget')
  const handle = { type: 'span', props: { 'data-handle': true }, children: [] }
  rt.mount({ type: widget.component, props: { handle }, children: [] })
  const tree = await rt.flush()
  return { rt, mod, ctx, state, requests, subscriptions, navigated, widget, dispose, tree }
}

function cleanup(ui) {
  delete globalThis.__cfOpen
  ui?.dispose?.()
}

const rowsOf = (tree) => find(tree, (x) => x.type === 'button' && RECENT.some((d) => d.title === x.props.title))
const groupsOf = (tree) => byType(tree, 'section')
const searchOf = (tree) => byType(tree, 'Input')[0]

for (const rel of ['src/client.js', 'lib/client.js']) {
  test(`${rel}: the widget groups the files by mission, newest mission first, in one request`, async () => {
    const ui = await setupWidget(rel)
    try {
      const { tree } = ui
      assert.deepEqual(ui.requests, ['recent'])
      const tile = byType(tree, 'Tile')[0]
      assert.equal(tile.props.title, 'widget.title')
      assert.ok(find(tile, (x) => x.props['data-handle']).length === 1, 'the handle sits in the header')
      assert.equal(byLabel(tile, 'widget.refresh').length, 1, 'a refresh button in the header')

      const groups = groupsOf(tree)
      assert.deepEqual(groups.map((g) => g.props['aria-label']), ['Weekly report', 'Write the test plan', 'widget.untitled'])
      const inFirstPlan = rowsOf(groups[1]).map((r) => r.props.title)
      assert.deepEqual(inFirstPlan, ['données.csv — export', 'supertest.md — plan de test'], 'newest first inside a mission')
      // Same rows as the popover: relative time, badge, one Download per file.
      assert.ok(textOf(rowsOf(groups[0])[0]).includes('3 min'))
      assert.ok(textOf(rowsOf(groups[0])[0]).includes('status.expired'))
      for (const d of RECENT) assert.equal(byLabel(tree, `files.download{"name":"${d.name}"}`).length, 1, d.name)
      assert.equal(byType(tree, 'AnchoredPopover').length, 0, 'the widget opens no popover')
    } finally {
      cleanup(ui)
    }
  })

  test(`${rel}: a mission's title opens its conversation`, async () => {
    const ui = await setupWidget(rel)
    try {
      const head = byLabel(groupsOf(ui.tree)[0], 'widget.openConversation{"title":"Weekly report"}')[0]
      assert.equal(head.type, 'button')
      head.props.onClick()
      assert.deepEqual(ui.navigated, ['/chat?mission=m2'])
    } finally {
      cleanup(ui)
    }
  })

  test(`${rel}: the search filters by file name and title, ignoring case and accents; Escape empties it`, async () => {
    const ui = await setupWidget(rel)
    try {
      let tree = ui.tree
      assert.equal(searchOf(tree).props['aria-label'], 'widget.search')
      searchOf(tree).props.onChange({ target: { value: 'DONNEES' } })
      tree = ui.rt.rerender()
      assert.deepEqual(rowsOf(tree).map((r) => r.props.title), ['données.csv — export'])
      assert.equal(groupsOf(tree).length, 1, 'a mission without a match is hidden')
      searchOf(tree).props.onChange({ target: { value: 'synthese' } })
      tree = ui.rt.rerender()
      assert.deepEqual(rowsOf(tree).map((r) => r.props.title), ['rapport — synthèse de la semaine'], 'the title counts')
      searchOf(tree).props.onChange({ target: { value: 'zzz' } })
      tree = ui.rt.rerender()
      assert.ok(textOf(tree).includes('widget.noMatch{"query":"zzz"}'))
      let prevented = false
      searchOf(tree).props.onKeyDown({ key: 'Escape', preventDefault: () => (prevented = true), stopPropagation: () => {} })
      tree = ui.rt.rerender()
      assert.equal(prevented, true)
      assert.equal(searchOf(tree).props.value, '')
      assert.equal(rowsOf(tree).length, RECENT.length)
      // Empty already: Escape is left to the host.
      prevented = false
      searchOf(tree).props.onKeyDown({ key: 'Escape', preventDefault: () => (prevented = true), stopPropagation: () => {} })
      assert.equal(prevented, false)
      assert.deepEqual(ui.requests, ['recent'], 'searching asks nothing of the host')
    } finally {
      cleanup(ui)
    }
  })

  test(`${rel}: a row opens the island on the right; no island: the window, with the sandboxed frame`, async () => {
    const opened = []
    globalThis.__cfOpen = (content, opts) => (opened.push({ content, opts }), true)
    const ui = await setupWidget(rel)
    try {
      let tree = ui.tree
      rowsOf(tree).find((r) => r.props.title === RECENT[0].title).props.onClick()
      tree = await ui.rt.flush()
      assert.deepEqual(opened, [{ content: { type: 'conversation-files:document', params: { id: uuid(1) } }, opts: { edge: 'right' } }])
      assert.equal(byType(tree, 'Dialog')[0].props.open, false)

      globalThis.__cfOpen = () => false
      rowsOf(tree).find((r) => r.props.title === RECENT[1].title).props.onClick()
      tree = await ui.rt.flush()
      tree = await ui.rt.flush()
      const dialog = byType(tree, 'Dialog')[0]
      assert.equal(dialog.props.open, true)
      assert.ok(textOf(byType(dialog, 'DialogTitle')[0]).includes('rapport.html'))
      const frame = byType(dialog, 'iframe')[0].props
      assert.equal(frame.sandbox, 'allow-scripts allow-forms')
      assert.equal(frame.src, `/api/ui/ui-documents/${uuid(2)}/document`)
      assert.equal('srcdoc' in frame, false)
      for (const node of find(tree, (x) => PORTALS.has(x.type))) {
        assert.equal(ancestors(node).find((a) => a.type === 'AnchoredPopover'), undefined, `${node.type} under a popover`)
      }
      dialog.props.onOpenChange(false)
      tree = ui.rt.rerender()
      assert.equal(byType(tree, 'Dialog')[0].props.open, false)
    } finally {
      cleanup(ui)
    }
  })

  test(`${rel}: Download in the widget saves the file through the shared downloader`, async () => {
    const ui = await setupWidget(rel)
    const clicked = []
    const saved = { fetch: globalThis.fetch, document: globalThis.document }
    globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '<p>SECRET-W</p><script type="text/markdown" id="source"># Plan</script>' })
    globalThis.document = { createElement: () => ({ style: {}, click() { clicked.push(this) }, remove() {} }), body: { appendChild: () => {} } }
    try {
      byLabel(ui.tree, 'files.download{"name":"supertest.md"}')[0].props.onClick()
      const tree = await ui.rt.flush()
      assert.deepEqual(clicked.map((l) => l.download), ['supertest.md'])
      assert.ok(!textOf(tree).includes('SECRET-W'), 'the downloaded text never reaches the tree')
    } finally {
      globalThis.fetch = saved.fetch
      if (saved.document === undefined) delete globalThis.document
      else globalThis.document = saved.document
      cleanup(ui)
    }
  })

  test(`${rel}: empty, loading and unavailable states`, async () => {
    let ui = await setupWidget(rel, { documents: [] })
    try {
      assert.ok(textOf(ui.tree).includes('widget.empty'))
      assert.equal(byType(ui.tree, 'Input').length, 0, 'no search over nothing')
    } finally {
      cleanup(ui)
    }
    ui = await setupWidget(rel)
    try {
      ui.state.fail = true
      byLabel(ui.tree, 'widget.refresh')[0].props.onClick()
      ui.rt.rerender() // the click's state change starts the request
      const tree = await ui.rt.flush()
      assert.deepEqual(ui.requests, ['recent', 'recent'], 'refresh asks again')
      assert.ok(textOf(tree).includes('files.unavailable'))
      assert.equal(rowsOf(tree).length, RECENT.length, 'the last list stays')
    } finally {
      cleanup(ui)
    }
    const rt = createRuntime()
    const mod = await loadClient(rel, rt)
    const registered = []
    const dispose = mod.apply({
      id: 'conversation-files',
      api: () => new Promise(() => {}), // never answers
      navigate: () => {},
      slots: { register: (entry, component) => (registered.push({ entry, component }), () => {}) },
    })
    try {
      rt.mount({ type: registered[0].component, props: {}, children: [] })
      const tree = await rt.flush()
      assert.ok(textOf(tree).includes('widget.loading'))
    } finally {
      dispose()
    }
  })

  test(`${rel}: live changes reload the widget once per burst, whatever the missions`, async () => {
    const ui = await setupWidget(rel)
    try {
      const live = ui.subscriptions.find((s) => s.topic === 'documents.changed').fn
      ui.state.documents = [doc(9, 9000, 'm4', 'New one', 'new.md — fresh', 'new.md', 'md'), ...RECENT]
      live({ missionId: 'm1' })
      live({ missionId: 'm4' })
      live({ missionId: 'm4' })
      let tree = await ui.rt.flush()
      assert.deepEqual(ui.requests, ['recent'], 'nothing before the debounce')
      await ui.rt.flush(ui.mod.DEBOUNCE_MS + 30)
      tree = await ui.rt.flush() // the reload's answer
      assert.deepEqual(ui.requests, ['recent', 'recent'], 'one reload for the burst')
      assert.equal(groupsOf(tree)[0].props['aria-label'], 'New one')
    } finally {
      cleanup(ui)
    }
  })

  test(`${rel}: the widget holds in 240 px: nothing wider, every text line can shrink`, async () => {
    const ui = await setupWidget(rel)
    try {
      for (const node of hosts(ui.tree)) {
        if (typeof node !== 'object' || ancestors(node).some((a) => a.type === 'Dialog')) continue
        const style = node.props.style ?? {}
        for (const prop of ['width', 'minWidth']) {
          if (typeof style[prop] === 'number') assert.ok(style[prop] <= 240, `${node.type} ${prop} ${style[prop]}`)
        }
      }
      const names = find(ui.tree, (x) => x.type === 'span' && RECENT.some((d) => d.name === textOf(x)))
      assert.equal(names.length, RECENT.length)
      for (const n of names) {
        assert.equal(n.props.style.textOverflow, 'ellipsis')
        assert.equal(n.props.style.minWidth, 0)
      }
      for (const g of groupsOf(ui.tree)) {
        const head = byType(g, 'button')[0]
        assert.equal(head.props.style.textOverflow, 'ellipsis', 'a long mission title ellipsizes')
      }
      assert.equal(byType(ui.tree, 'Input')[0].props.style.minWidth, 0)
    } finally {
      cleanup(ui)
    }
  })
}
