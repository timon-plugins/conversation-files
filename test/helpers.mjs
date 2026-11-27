// Test doubles for the Timon PluginContext pieces the plugin uses.
// Not shipped (outside the package `files` allow-list). Router double copied
// from the mission-tags plugin.

import { createHandlers } from '../lib/routes.js'
import { createLive } from '../lib/live.js'

/**
 * `ctx.missions` stand-in, bounded by the caller like Timon's: `get` answers
 * undefined for a mission of another account.
 */
export function createMissions(all, currentUser) {
  return {
    async get(id) {
      return all.find((m) => m.id === id && m.owner === currentUser()?.id)
    },
  }
}

/**
 * `ctx.ui.documents` stand-in, bounded like Timon's facade
 * (`ui-documents-facade.js`): with `missionId`, the documents of a mission the
 * caller sees, else `[]`; without, the caller's own; newest first; `limit`
 * clamped to 1..500. Each document is the `PluginUiDocument` view: no HTML.
 */
export function createDocuments(all, missionRows, currentUser) {
  const visible = (missionId) => missionRows.some((m) => m.id === missionId && m.owner === currentUser()?.id)
  const view = ({ html, owner, ...doc }) => doc
  return {
    calls: [],
    disabled: false,
    async list(filter = {}) {
      this.calls.push(filter)
      if (this.disabled) throw Object.assign(new Error('module @timon/ui-documents is disabled'), { code: 'module_disabled' })
      const limit = Math.max(1, Math.min(500, Math.floor(filter.limit ?? 100)))
      const rows = filter.missionId !== undefined
        ? (visible(filter.missionId) ? all.filter((d) => d.missionId === filter.missionId) : [])
        : all.filter((d) => visible(d.missionId))
      return [...rows].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit).map(view)
    },
    // Like the facade's `get`: undefined for a non-string id, an unknown one, or
    // one whose mission the caller does not see.
    async get(id) {
      this.calls.push({ get: id })
      if (this.disabled) throw Object.assign(new Error('module @timon/ui-documents is disabled'), { code: 'module_disabled' })
      if (typeof id !== 'string') return undefined
      const doc = all.find((d) => d.id === id.toLowerCase())
      return doc && visible(doc.missionId) ? view(doc) : undefined
    },
  }
}

/** `ctx.realtime` stand-in: records what is published. */
export function createRealtime() {
  return {
    published: [],
    publish(topic, payload, opts) {
      if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(topic)) throw new Error('invalid topic')
      if (!opts?.ownerUserId) throw new Error('ownerUserId required')
      this.published.push({ topic, payload, ownerUserId: opts.ownerUserId })
    },
  }
}

/** `ctx.events` stand-in. `emit(who, kind, ev)` runs the handlers inside `who`'s identity. */
export function createEvents(setCurrent) {
  const handlers = new Map()
  return {
    handlers,
    on(kind, handler) {
      if (!handlers.has(kind)) handlers.set(kind, [])
      handlers.get(kind).push(handler)
      return () => handlers.set(kind, handlers.get(kind).filter((h) => h !== handler))
    },
    async emit(who, kind, ev) {
      for (const handler of handlers.get(kind) ?? []) {
        setCurrent(who)
        try {
          await handler(ev)
        } finally {
          setCurrent(undefined)
        }
      }
    },
  }
}

/** Minimal Express-like router: records handlers, dispatches with path params. */
export function createRouter() {
  const routes = []
  const router = {}
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    router[method] = (path, handler) => routes.push({ method, path, handler })
  }
  router.routes = routes
  router.dispatch = async (method, url, body) => {
    const [path, qs = ''] = url.split('?')
    for (const r of routes) {
      if (r.method !== method) continue
      const names = []
      const re = new RegExp('^' + r.path.replace(/:([a-z]+)/g, (_, n) => (names.push(n), '([^/]+)')) + '$')
      const m = re.exec(path)
      if (!m) continue
      const params = Object.fromEntries(names.map((n, i) => [n, decodeURIComponent(m[i + 1])]))
      const query = Object.fromEntries(new URLSearchParams(qs))
      const res = {
        statusCode: 200,
        body: undefined,
        status(code) {
          this.statusCode = code
          return this
        },
        json(payload) {
          this.body = JSON.parse(JSON.stringify(payload))
          return this
        },
        end() {
          return this
        },
      }
      await r.handler({ params, query, body }, res)
      return { status: res.statusCode, body: res.body }
    }
    return { status: 404, body: { error: 'no_route' } }
  }
  return router
}

export const ALICE = { id: 'user-alice', email: 'alice@example.test', name: 'Alice' }
export const BOB = { id: 'user-bob', email: 'bob@example.test', name: 'Bob' }

/** Fixture missions with fictitious agents (never real names). */
export function fixtureMissions() {
  return [
    { id: 'm-a1', owner: ALICE.id, title: 'Write the test plan', agent_name: 'acme.coder', status: 'running' },
    { id: 'm-a2', owner: ALICE.id, title: 'No files here', agent_name: 'acme.reviewer', status: 'running' },
    { id: 'm-a3', owner: ALICE.id, title: 'Asked and left', agent_name: 'acme.coder', status: 'completed' },
    { id: 'm-b1', owner: BOB.id, title: 'Bob work', agent_name: 'other.coder', status: 'running' },
  ]
}

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

/** Fixture documents in the shape of Timon's `UiDocumentView` (plus `html` and `owner`, dropped by the double). */
export function fixtureDocuments() {
  const base = { bridge: 'timon', height: null, expectsReply: false, resolvedBy: null, resolvedAt: null, project: null, taskId: null }
  return [
    { ...base, id: uuid(1), missionId: 'm-a1', missionTitle: 'Write the test plan', title: 'supertest.md — the plan of the end-to-end tests', origin: { kind: 'agent', id: 'acme.coder' }, status: 'shown', createdAt: 1_000, html: '<p>SECRET HTML</p>', owner: ALICE.id },
    { ...base, id: uuid(2), missionId: 'm-a1', missionTitle: 'Write the test plan', title: 'rapport — synthèse de la semaine', origin: { kind: 'agent', id: 'acme.coder' }, status: 'answered', expectsReply: true, resolvedBy: { kind: 'user', id: ALICE.id }, resolvedAt: 5_000, createdAt: 3_000, html: '<form></form>', owner: ALICE.id },
    { ...base, id: uuid(3), missionId: 'm-a1', missionTitle: 'Write the test plan', title: 'Pick a slot', origin: { kind: 'plugin', id: 'acme-forms' }, status: 'pending', expectsReply: true, createdAt: 2_000, html: '<form></form>', owner: ALICE.id },
    { ...base, id: uuid(4), missionId: 'm-b1', missionTitle: 'Bob work', title: 'secret-bob.md — not for Alice', origin: { kind: 'agent', id: 'other.coder' }, status: 'shown', createdAt: 4_000, html: '<p>BOB</p>', owner: BOB.id },
    // An agent's question left pending on a mission that ended: expired.
    { ...base, id: uuid(5), missionId: 'm-a3', missionTitle: 'Asked and left', title: 'choix.md — which option', origin: { kind: 'agent', id: 'acme.coder' }, status: 'pending', expectsReply: true, createdAt: 6_000, html: '<form></form>', owner: ALICE.id },
    // A plugin's form pending on that same ended mission: not expired (the plugin gets the answer).
    { ...base, id: uuid(6), missionId: 'm-a3', missionTitle: 'Asked and left', title: 'Plugin form', origin: { kind: 'plugin', id: 'acme-forms' }, status: 'pending', expectsReply: true, createdAt: 5_500, html: '<form></form>', owner: ALICE.id },
  ]
}

/** The plugin's host half over the doubles, and `call(user, method, url)` that sets the caller for the request. */
export function setup({ missions: missionRows = fixtureMissions(), documents: docRows = fixtureDocuments() } = {}) {
  let current
  const user = () => current
  const missions = createMissions(missionRows, user)
  const documents = createDocuments(docRows, missionRows, user)
  const realtime = createRealtime()
  const errors = []
  const log = { error: (...a) => errors.push(a) }
  const router = createRouter()
  createHandlers({ user, missions, documents, log }).mount(router)
  const events = createEvents((who) => (current = who))
  createLive({ user, realtime, log }).register(events)
  async function call(who, method, url, body) {
    current = who
    try {
      return await router.dispatch(method, url, body)
    } finally {
      current = undefined
    }
  }
  return { missions, documents, realtime, router, events, emit: events.emit, call, errors }
}
