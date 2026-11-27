// Phase B, driven as a person would: the "Files (N)" button under the agent's
// messages, its popover, the island, the window fallback, the download and the
// live counter. Security rules each have their own test (HANDOFF D4, and
// mission-tags D19 for portals under an AnchoredPopover).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolveObjectURL } from 'node:buffer'
import { createRuntime, loadClient, PORTALS, find, byType, byLabel, ancestors, textOf, hosts } from './ui-runtime.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const ok = (body) => ({ ok: true, status: 200, json: async () => body })

const DOCS = [
  { id: uuid(1), title: 'supertest.md — the test plan', name: 'supertest.md', ext: 'md', status: 'shown', expired: false, created_at: 2000, updated_at: 2000, origin: { kind: 'agent', id: 'acme.coder' } },
  { id: uuid(2), title: 'rapport — synthèse', name: 'rapport.html', ext: 'html', status: 'pending', expired: true, created_at: 1000, updated_at: 1000, origin: { kind: 'agent', id: 'acme.coder' } },
]

const BOOTSTRAP = "<script>(function () { window.timon = { appInfo: { name: 'timon-document', version: 1 } }; })();</script>"
const PAGES = {
  [uuid(1)]: `<!doctype html>${BOOTSTRAP}<p>SECRET-PREVIEW</p><script type="text/markdown" id="source">\n# Supertest\n\nSteps.\n</script>`,
  [uuid(2)]: `<!doctype html>${BOOTSTRAP}<h1>SECRET-REPORT</h1>`,
}

async function setupUi(rel, { documents = DOCS } = {}) {
  const rt = createRuntime()
  const mod = await loadClient(rel, rt)
  const requests = []
  const subscriptions = []
  const registered = []
  const state = { documents, fail: false }
  const ctx = {
    id: 'conversation-files',
    api: async (path) => {
      requests.push(path)
      if (state.fail) return { ok: false, status: 500, json: async () => ({ code: 'internal' }) }
      if (path.startsWith('documents?')) return ok({ documents: state.documents })
      const m = /^documents\/(.+)$/.exec(path)
      const doc = m && state.documents.find((d) => d.id === decodeURIComponent(m[1]))
      if (doc) return ok({ document: { ...doc, mission_id: 'm1', mission_title: 'The mission' } })
      return { ok: false, status: 404, json: async () => ({ code: 'not_found' }) }
    },
    navigate: () => {},
    realtime: { subscribe: (topic, fn) => (subscriptions.push({ topic, fn }), () => {}) },
    slots: { register: (entry, component) => (registered.push({ entry, component }), () => {}) },
  }
  const dispose = mod.apply(ctx)
  const slot = (name) => registered.find((r) => r.entry.slot === name)
  return { rt, mod, ctx, state, requests, subscriptions, slot, dispose }
}

async function mountButton(ui, message = { role: 'agent', missionId: 'm1' }) {
  globalThis.__cfMessage = message
  ui.rt.mount({ type: ui.slot('chat.message.action').component, props: {}, children: [] })
  return ui.rt.flush()
}

const popoverOf = (tree) => byType(tree, 'AnchoredPopover')[0]
const button = (tree) => byType(tree, 'MessageActionButton')[0]

/** No kit part with a portal of its own is drawn inside an AnchoredPopover. */
function assertNoNestedPortal(tree) {
  for (const node of find(tree, (x) => PORTALS.has(x.type))) {
    const inside = ancestors(node).find((a) => a.type === 'AnchoredPopover')
    assert.equal(inside, undefined, `${node.type} is drawn inside the AnchoredPopover "${inside?.props.label}": its portal opens under the popover and a press on it closes the popover`)
  }
}

/** A browser stand-in for the download: fetch, a document that records the link. */
function browserDouble(pages = PAGES, { status = 200 } = {}) {
  const fetched = []
  const clicked = []
  const appended = []
  const env = {
    fetch: async (url, init) => {
      fetched.push({ url, init })
      const id = /ui-documents\/([^/]+)\/document$/.exec(url)?.[1]
      return { ok: status === 200 && id in pages, status: id in pages ? status : 404, text: async () => pages[id] }
    },
    Blob,
    URL,
    document: {
      createElement: (tag) => {
        const el = { tag, style: {}, removed: false, click() { clicked.push(this) }, remove() { this.removed = true } }
        return el
      },
      body: { appendChild: (el) => appended.push(el) },
    },
  }
  return { env, fetched, clicked, appended }
}

const blobText = (url) => resolveObjectURL(url).text()
const blobType = (url) => resolveObjectURL(url).type

function cleanup(ui) {
  delete globalThis.__cfMessage
  delete globalThis.__cfIsland
  delete globalThis.__cfOpen
  ui?.dispose?.()
}

for (const rel of ['src/client.js', 'lib/client.js']) {
  test(`${rel}: no button under the user's messages, none without files, "Files (2)" with two`, async () => {
    let ui = await setupUi(rel)
    try {
      let tree = await mountButton(ui, { role: 'user', missionId: 'm1' })
      assert.equal(byType(tree, 'MessageActionButton').length, 0, 'nothing under a user message')
      assert.deepEqual(ui.requests, [], 'and nothing asked for it')
      tree = await mountButton(ui, { role: 'agent', missionId: null })
      assert.equal(byType(tree, 'MessageActionButton').length, 0, 'nothing without a mission')
    } finally {
      cleanup(ui)
    }
    ui = await setupUi(rel, { documents: [] })
    try {
      const tree = await mountButton(ui)
      assert.deepEqual(ui.requests, ['documents?mission=m1'])
      assert.equal(byType(tree, 'MessageActionButton').length, 0, 'hidden when the mission has no document')
      assert.equal(byType(tree, 'AnchoredPopover').length, 0)
    } finally {
      cleanup(ui)
    }
    ui = await setupUi(rel)
    try {
      const tree = await mountButton(ui)
      assert.equal(button(tree).props.label, 'chat.files{"count":2}')
      assert.equal(button(tree).props.pressed, false)
      assert.equal(popoverOf(tree).props.open, false)
    } finally {
      cleanup(ui)
    }
  })

  test(`${rel}: the popover lists one row and one Download button per document`, async () => {
    const ui = await setupUi(rel)
    try {
      let tree = await mountButton(ui)
      button(tree).props.onClick()
      tree = await ui.rt.flush()
      const popover = popoverOf(tree)
      assert.equal(popover.props.open, true)
      assert.equal(button(tree).props.pressed, true, 'the button says it is open')
      assert.equal(popover.props.width, 240)
      assert.equal(popover.props.maxHeight, 360)
      assert.equal(popover.props.placement, 'below')
      assert.equal(popover.props.sheet, true)
      assert.equal(popover.props.label, 'files.title')
      assert.equal(popover.props.anchorRef, ancestors(button(tree)).find((a) => a.type === 'span').props.ref, 'anchored to the button')

      const rows = find(popover, (x) => x.type === 'button' && DOCS.some((d) => d.title === x.props.title))
      assert.deepEqual(rows.map((r) => r.props.title), DOCS.map((d) => d.title), 'one row per document, full title as its tooltip')
      for (const r of rows) assert.equal(r.props.type, 'button', 'a real button: Enter and Space open it')
      assert.ok(textOf(rows[0]).includes('supertest.md'))
      assert.ok(textOf(rows[0]).includes('3 min'), 'relative time')
      assert.ok(!/status\./.test(textOf(rows[0])), 'a shown document has no badge')
      assert.ok(textOf(rows[1]).includes('status.expired'), 'pending on an ended mission reads expired')

      for (const d of DOCS) {
        const label = `files.download{"name":"${d.name}"}`
        const dl = byLabel(popover, label)
        assert.equal(dl.length, 1, `one Download button for ${d.name}`)
        assert.equal(dl[0].type, 'button')
        assert.equal(dl[0].props.title, label, 'its tooltip is a title attribute')
      }
      assertNoNestedPortal(tree)
      // The button again closes it.
      button(tree).props.onClick()
      tree = ui.rt.rerender()
      assert.equal(popoverOf(tree).props.open, false)
    } finally {
      cleanup(ui)
    }
  })

  test(`${rel}: nothing with a portal of its own is drawn under the AnchoredPopover, in any state`, async () => {
    const ui = await setupUi(rel)
    try {
      let tree = await mountButton(ui)
      button(tree).props.onClick()
      tree = await ui.rt.flush()
      assertNoNestedPortal(tree)
      // A failed download and a failed reload show their notes inside the panel: still no portal.
      const realFetch = globalThis.fetch
      globalThis.fetch = async () => ({ ok: false, status: 404, text: async () => '' })
      try {
        byLabel(popoverOf(tree), 'files.download{"name":"supertest.md"}')[0].props.onClick()
        tree = await ui.rt.flush()
      } finally {
        globalThis.fetch = realFetch
      }
      assert.ok(textOf(popoverOf(tree)).includes('files.downloadFailed{"name":"supertest.md"}'))
      assertNoNestedPortal(tree)
      // The static side: the panel's own components import no portal part.
      const source = readFileSync(join(root, rel), 'utf8')
      for (const name of ['DropdownMenu', 'Select', 'Tooltip']) assert.ok(!new RegExp(`\\b${name}\\b`).test(source.replace(/^\s*\/\/.*$/gm, '')), `${name} is not used`)
    } finally {
      cleanup(ui)
    }
  })

  test(`${rel}: a row opens the document in an island on the right and closes the popover`, async () => {
    const ui = await setupUi(rel)
    const opened = []
    globalThis.__cfOpen = (content, opts) => (opened.push({ content, opts }), true)
    try {
      let tree = await mountButton(ui)
      button(tree).props.onClick()
      tree = await ui.rt.flush()
      find(popoverOf(tree), (x) => x.type === 'button' && x.props.title === DOCS[0].title)[0].props.onClick()
      tree = await ui.rt.flush()
      assert.deepEqual(opened, [{ content: { type: 'conversation-files:document', params: { id: uuid(1) } }, opts: { edge: 'right' } }])
      assert.equal(popoverOf(tree).props.open, false)
      assert.equal(byType(tree, 'Dialog')[0].props.open, false, 'no window when the island opened')
    } finally {
      cleanup(ui)
    }
  })

  test(`${rel}: no island possible: a window opens once the popover has closed, outside it`, async () => {
    const ui = await setupUi(rel)
    globalThis.__cfOpen = () => false
    try {
      let tree = await mountButton(ui)
      button(tree).props.onClick()
      tree = await ui.rt.flush()
      find(popoverOf(tree), (x) => x.type === 'button' && x.props.title === DOCS[1].title)[0].props.onClick()
      tree = ui.rt.rerender()
      assert.equal(popoverOf(tree).props.open, false, 'the popover closes first')
      assert.equal(byType(tree, 'Dialog')[0].props.open, false, 'the window waits for it')
      tree = await ui.rt.flush()
      assert.equal(byType(tree, 'Dialog')[0].props.open, true, 'then the window opens')
      tree = await ui.rt.flush() // its document's row is read
      const dialog = byType(tree, 'Dialog')[0]
      assert.equal(ancestors(dialog).find((a) => a.type === 'AnchoredPopover'), undefined, 'outside the popover')
      assert.ok(textOf(byType(dialog, 'DialogTitle')[0]).includes('rapport.html'))
      const frame = byType(dialog, 'iframe')[0]
      assert.equal(frame.props.sandbox, 'allow-scripts allow-forms')
      assert.equal(frame.props.src, `/api/ui/ui-documents/${uuid(2)}/document`)
      assertNoNestedPortal(tree)
      // Closing the window.
      dialog.props.onOpenChange(false)
      tree = ui.rt.rerender()
      assert.equal(byType(tree, 'Dialog')[0].props.open, false)
    } finally {
      cleanup(ui)
    }
  })

  test(`${rel}: the island frame is sandboxed with scripts and forms only, on Timon's URL, never inline`, async () => {
    const ui = await setupUi(rel)
    const titles = []
    globalThis.__cfIsland = { params: { id: uuid(1) }, setTitle: (v) => titles.push(v) }
    try {
      ui.rt.mount({ type: ui.slot('island.content').component, props: {}, children: [] })
      const tree = await ui.rt.flush()
      assert.ok(ui.requests.includes(`documents/${uuid(1)}`), 'reads its row from GET /documents/:id')
      const frames = byType(tree, 'iframe')
      assert.equal(frames.length, 1)
      const frame = frames[0].props
      assert.equal(frame.sandbox, 'allow-scripts allow-forms')
      assert.ok(!String(frame.sandbox).includes('allow-same-origin'), 'never the plugin origin')
      assert.equal(frame.src, `/api/ui/ui-documents/${uuid(1)}/document`)
      assert.equal('srcdoc' in frame, false, 'never srcdoc')
      assert.equal('srcDoc' in frame, false, 'never srcDoc')
      assert.equal(frame.referrerPolicy, 'no-referrer')
      assert.equal(frame.title, 'supertest.md')
      assert.deepEqual(titles, ['supertest.md'], 'the tab is named after the file')
      assert.ok(byLabel(tree, 'files.download{"name":"supertest.md"}').length === 1, 'a Download button in the header')
      for (const node of hosts(tree)) {
        if (typeof node !== 'object') continue
        assert.equal('dangerouslySetInnerHTML' in node.props, false, `${node.type} sets no inner HTML`)
      }
    } finally {
      cleanup(ui)
    }
  })

  test(`${rel}: a document no longer kept says so and loads no frame`, async () => {
    const ui = await setupUi(rel)
    globalThis.__cfIsland = { params: { id: uuid(9) }, setTitle: () => {} }
    try {
      ui.rt.mount({ type: ui.slot('island.content').component, props: {}, children: [] })
      const tree = await ui.rt.flush()
      assert.ok(textOf(tree).includes('island.gone'))
      assert.equal(byType(tree, 'iframe').length, 0)
    } finally {
      cleanup(ui)
    }
  })

  test(`${rel}: the island refuses any param that is not a document UUID`, async () => {
    const ui = await setupUi(rel)
    try {
      const { parseParams } = ui.slot('island.content').entry.island
      for (const raw of [null, undefined, 'x', [], {}, { id: 'x' }, { id: '../x' }, { id: `${uuid(1)}x` }, { id: 42 }]) {
        assert.equal(parseParams(raw), null, JSON.stringify(raw))
      }
      assert.deepEqual(parseParams({ id: uuid(1) }), { id: uuid(1) })
      assert.deepEqual(parseParams({ id: uuid(1).toUpperCase(), title: 'dropped' }), { id: uuid(1) }, 'lower-cased, nothing but the id')
    } finally {
      cleanup(ui)
    }
  })

  test(`${rel}: the code never writes a document's HTML into the page`, () => {
    // Comment lines dropped: they may name what is forbidden.
    const code = readFileSync(join(root, rel), 'utf8').replace(/^\s*\/\/.*$/gm, '')
    for (const word of ['allow-same-origin', 'srcdoc', 'srcDoc', 'dangerouslySetInnerHTML', 'innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'createContextualFragment', 'DOMParser']) {
      assert.ok(!code.includes(word), `${rel} uses ${word}`)
    }
  })

  test(`${rel}: download: the markdown source as supertest.md, else the HTML without Timon's bootstrap`, async () => {
    const mod = await loadClient(rel, createRuntime())
    const b = browserDouble()
    const download = mod.createDownloader(b.env)
    const md = await download(DOCS[0])
    assert.deepEqual(b.fetched[0], { url: `/api/ui/ui-documents/${uuid(1)}/document`, init: { credentials: 'same-origin', cache: 'no-store' } })
    assert.equal(md.fileName, 'supertest.md')
    assert.equal(b.clicked.length, 1)
    assert.equal(b.clicked[0].download, 'supertest.md')
    assert.equal(b.clicked[0].removed, true, 'the link goes away')
    assert.equal(await blobText(b.clicked[0].href), '# Supertest\n\nSteps.')
    assert.equal(blobType(b.clicked[0].href), 'text/markdown;charset=utf-8')

    const html = await download(DOCS[1])
    assert.equal(html.fileName, 'rapport.html')
    const text = await blobText(b.clicked[1].href)
    assert.equal(text, '<!doctype html><h1>SECRET-REPORT</h1>', 'bootstrap removed')
    assert.ok(!text.includes('timon-document'))
  })

  test(`${rel}: download refused by Timon: an error, no file`, async () => {
    const mod = await loadClient(rel, createRuntime())
    const b = browserDouble(PAGES, { status: 404 })
    await assert.rejects(mod.createDownloader(b.env)(DOCS[0]))
    assert.equal(b.clicked.length, 0)
    assert.equal(b.appended.length, 0)
  })

  test(`${rel}: the popover's Download saves the file and leaves no HTML in the page`, async () => {
    const ui = await setupUi(rel)
    const b = browserDouble()
    const saved = { fetch: globalThis.fetch, document: globalThis.document }
    globalThis.fetch = b.env.fetch
    globalThis.document = b.env.document
    try {
      let tree = await mountButton(ui)
      button(tree).props.onClick()
      tree = await ui.rt.flush()
      for (const d of DOCS) byLabel(popoverOf(tree), `files.download{"name":"${d.name}"}`)[0].props.onClick()
      tree = await ui.rt.flush()
      assert.deepEqual(b.clicked.map((l) => l.download), ['supertest.md', 'rapport.html'])
      const all = JSON.stringify([...hosts(tree)].map((n) => (typeof n === 'string' ? n : { type: n.type, props: Object.keys(n.props) })))
      assert.ok(!textOf(tree).includes('SECRET-'), 'the downloaded text never reaches the tree')
      assert.ok(!all.includes('SECRET-'))
      assert.equal(popoverOf(tree).props.open, true, 'the popover stays open')
    } finally {
      globalThis.fetch = saved.fetch
      if (saved.document === undefined) delete globalThis.document
      else globalThis.document = saved.document
      cleanup(ui)
    }
  })

  test(`${rel}: a failed reload says "Unavailable" in the popover and keeps the list`, async () => {
    const ui = await setupUi(rel)
    try {
      let tree = await mountButton(ui)
      ui.state.fail = true
      button(tree).props.onClick() // opening reloads the list
      tree = await ui.rt.flush()
      assert.ok(textOf(popoverOf(tree)).includes('files.unavailable'))
      assert.equal(find(popoverOf(tree), (x) => x.type === 'button' && DOCS.some((d) => d.title === x.props.title)).length, 2)
    } finally {
      cleanup(ui)
    }
  })

  test(`${rel}: the counter follows live changes, one reload per burst (150 ms debounce)`, async () => {
    const ui = await setupUi(rel)
    try {
      let tree = await mountButton(ui)
      assert.equal(button(tree).props.label, 'chat.files{"count":2}')
      const listCalls = () => ui.requests.filter((r) => r === 'documents?mission=m1').length
      assert.equal(listCalls(), 1)
      ui.state.documents = [{ ...DOCS[0], id: uuid(3), title: 'third.csv — data', name: 'third.csv', ext: 'csv', created_at: 3000 }, ...DOCS]
      const live = ui.subscriptions.find((s) => s.topic === 'documents.changed').fn
      live({ missionId: 'm1' })
      live({ missionId: 'm1' })
      live({ missionId: 'm1' })
      live({ missionId: 'm-elsewhere' })
      tree = await ui.rt.flush()
      assert.equal(listCalls(), 1, 'nothing before the debounce')
      tree = await ui.rt.flush(ui.mod.DEBOUNCE_MS + 30)
      assert.equal(listCalls(), 2, 'one reload for the burst')
      assert.ok(!ui.requests.some((r) => r.includes('m-elsewhere')), 'an unseen mission is not read')
      assert.equal(button(tree).props.label, 'chat.files{"count":3}')
    } finally {
      cleanup(ui)
    }
  })
}

test('the debouncer gathers calls per key', async () => {
  const ui = await setupUi('src/client.js')
  try {
    const seen = []
    const d = ui.mod.createDebouncer((k) => seen.push(k), 20)
    d.schedule('a')
    d.schedule('b')
    d.schedule('a')
    await new Promise((r) => setTimeout(r, 40))
    assert.deepEqual(seen.sort(), ['a', 'b'])
    d.schedule('a')
    d.cancel()
    await new Promise((r) => setTimeout(r, 40))
    assert.deepEqual(seen.sort(), ['a', 'b'], 'cancel drops what waits')
  } finally {
    cleanup(ui)
  }
})

// 2026-11-27, found while writing phase B: three agent messages mounting together
// made two requests, the second taken for a change during the first.
test('buttons mounting together share one request; a change during a reload runs one more', async () => {
  const ui0 = await setupUi('src/client.js')
  try {
    const asked = []
    const docs = ui0.mod.createMissionDocuments(async (path) => (asked.push(path), { documents: [] }))
    await Promise.all([docs.load('m'), docs.load('m'), docs.load('m')])
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(asked.length, 1)
  } finally {
    cleanup(ui0)
  }
})

test('a change during a reload runs one more reload', async () => {
  const ui = await setupUi('src/client.js')
  try {
    let release
    const asked = []
    const docs = ui.mod.createMissionDocuments(async (path) => {
      asked.push(path)
      if (asked.length === 1) await new Promise((r) => (release = r))
      return { documents: [{ id: String(asked.length), created_at: asked.length }] }
    })
    const first = docs.refresh('m')
    docs.refresh('m')
    release()
    await first
    await new Promise((r) => setTimeout(r, 0))
    assert.equal(asked.length, 2)
    assert.deepEqual(docs.get('m').map((d) => d.id), ['2'])
  } finally {
    cleanup(ui)
  }
})
