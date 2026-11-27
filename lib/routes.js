// HTTP routes of the plugin, mounted by Timon under /api/plugins/conversation-files/.
// Every handler reads the caller with `user()` at request time. Nothing is
// stored: the documents are read from Timon (`ctx.ui.documents`) on each call.

import { documentRow, isDocumentId, sortDocuments } from './logic.js'

/** Timon keeps at most 50 documents per mission: one page holds them all. */
export const LIMIT_DEFAULT = 50
export const LIMIT_MAX = 50
/** A Timon mission id, as `ctx.ui.documents` accepts it. */
const MISSION_ID = /^[A-Za-z0-9-]{1,64}$/

class RouteError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

/** The SDK's error shape (`apiError`): English sentence in `error`, stable `code`. */
function errorBody(code, message) {
  return { error: message, code }
}

function parseLimit(raw) {
  if (raw === undefined || raw === '') return LIMIT_DEFAULT
  const limit = Number(raw)
  if (!Number.isInteger(limit) || limit < 1) throw new RouteError(400, 'invalid_request', '`limit` must be a positive integer')
  return Math.min(limit, LIMIT_MAX)
}

/** `GET /recent`: the documents of every mission, as many as Timon lists in one call. */
export const RECENT_DEFAULT = 200
export const RECENT_MAX = 500

function parseRecentLimit(raw) {
  if (raw === undefined || raw === '') return RECENT_DEFAULT
  const limit = Number(raw)
  if (!Number.isInteger(limit) || limit < 1) throw new RouteError(400, 'invalid_request', '`limit` must be a positive integer')
  return Math.min(limit, RECENT_MAX)
}

export function createHandlers({ user, missions, documents, log }) {
  function callerId() {
    const id = user()?.id
    if (typeof id !== 'string' || !id) throw new RouteError(401, 'unauthenticated', 'a signed-in account is required')
    return id
  }

  /** The mission as the caller sees it, or null: another account's, or a deleted one, is not. */
  async function visibleMission(missionId) {
    try {
      const m = await missions.get(missionId)
      return m && typeof m === 'object' ? m : null
    } catch (err) {
      if (err && (err.code === 'not_found' || err.code === 'invalid')) return null
      throw err
    }
  }

  /** Timon's `PluginUiDocumentError` `module_disabled` becomes a 503. */
  async function fromTimon(read) {
    try {
      return await read()
    } catch (err) {
      if (err && err.code === 'module_disabled') throw new RouteError(503, 'module_disabled', 'conversation documents are turned off on this Timon')
      throw err
    }
  }

  async function listDocuments(req) {
    callerId()
    const missionId = req.query?.mission
    if (typeof missionId !== 'string' || !MISSION_ID.test(missionId)) {
      throw new RouteError(400, 'invalid_request', 'expected ?mission=<mission id>')
    }
    const limit = parseLimit(req.query?.limit)
    const mission = await visibleMission(missionId)
    if (!mission) throw new RouteError(404, 'not_found', 'mission not found')
    const docs = await fromTimon(() => documents.list({ missionId, limit }))
    // `list` is bounded by the caller too; a row of another mission never shows.
    const rows = (Array.isArray(docs) ? docs : [])
      .filter((d) => d && d.missionId === missionId)
      .map((d) => documentRow(d, mission.status))
    return { documents: sortDocuments(rows).slice(0, limit) }
  }

  /** One document, for the island (title, status) without reading its whole mission. */
  async function getDocument(req) {
    callerId()
    const id = req.params?.id
    if (!isDocumentId(id)) throw new RouteError(404, 'not_found', 'document not found')
    const doc = await fromTimon(() => documents.get(id))
    if (!doc || typeof doc !== 'object') throw new RouteError(404, 'not_found', 'document not found')
    // Timon already bounds `get` by the caller; the mission is read for its status.
    const mission = await visibleMission(doc.missionId)
    if (!mission) throw new RouteError(404, 'not_found', 'document not found')
    return {
      document: {
        ...documentRow(doc, mission.status),
        mission_id: String(doc.missionId),
        mission_title: typeof doc.missionTitle === 'string' ? doc.missionTitle : typeof mission.title === 'string' ? mission.title : null,
      },
    }
  }

  /**
   * The documents of the caller's latest missions, for the widget (D8): one
   * `list` without a mission, which Timon bounds to the caller's missions (a
   * superadmin's view is Timon's own). A mission is only read when it holds an
   * agent's pending document, the one case where its status changes the row
   * (`expired`); an unreadable mission says nothing (not expired).
   */
  async function listRecent(req) {
    callerId()
    const limit = parseRecentLimit(req.query?.limit)
    const docs = await fromTimon(() => documents.list({ limit }))
    const list = (Array.isArray(docs) ? docs : []).filter((d) => d && typeof d === 'object' && typeof d.missionId === 'string' && d.missionId)
    const asking = [...new Set(list.filter((d) => d.status === 'pending' && d.origin?.kind === 'agent').map((d) => d.missionId))]
    const statuses = new Map()
    await Promise.all(asking.map(async (id) => {
      try {
        const m = await visibleMission(id)
        if (m && typeof m.status === 'string') statuses.set(id, m.status)
      } catch (err) {
        log?.error?.('conversation-files could not read a mission status', err)
      }
    }))
    const rows = list.map((d) => ({
      ...documentRow(d, statuses.get(d.missionId)),
      mission_id: String(d.missionId),
      mission_title: typeof d.missionTitle === 'string' ? d.missionTitle : null,
    }))
    return { documents: sortDocuments(rows).slice(0, limit) }
  }

  const table = [
    ['get', '/documents', listDocuments],
    ['get', '/documents/:id', getDocument],
    ['get', '/recent', listRecent],
  ]

  function wrap(handler) {
    return async (req, res) => {
      try {
        res.json(await handler(req))
      } catch (err) {
        if (err instanceof RouteError) {
          res.status(err.status).json(errorBody(err.code, err.message))
          return
        }
        log?.error?.('conversation-files route failed', err)
        res.status(500).json(errorBody('internal', 'internal error'))
      }
    }
  }

  return {
    table,
    /** Mounts every route on an Express-compatible router. */
    mount(router) {
      for (const [method, path, handler] of table) router[method](path, wrap(handler))
      return router
    },
  }
}
