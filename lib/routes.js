// HTTP routes of the plugin, mounted by Timon under /api/plugins/conversation-files/.
// Every handler reads the caller with `user()` at request time. Nothing is
// stored: the documents are read from Timon (`ctx.ui.documents`) on each call.

import { documentRow, sortDocuments } from './logic.js'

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

export function createHandlers({ user, missions, documents, log }) {
  function callerId() {
    const id = user()?.id
    if (typeof id !== 'string' || !id) throw new RouteError(401, 'unauthenticated', 'a signed-in account is required')
    return id
  }

  /** Whether the caller sees the mission: another account's, or a deleted one, does not. */
  async function visible(missionId) {
    try {
      const m = await missions.get(missionId)
      return Boolean(m && typeof m === 'object')
    } catch (err) {
      if (err && (err.code === 'not_found' || err.code === 'invalid')) return false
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
    if (!(await visible(missionId))) throw new RouteError(404, 'not_found', 'mission not found')
    let docs
    try {
      docs = await documents.list({ missionId, limit })
    } catch (err) {
      if (err && err.code === 'module_disabled') throw new RouteError(503, 'module_disabled', 'conversation documents are turned off on this Timon')
      throw err
    }
    // `list` is bounded by the caller too; a row of another mission never shows.
    const rows = (Array.isArray(docs) ? docs : []).filter((d) => d && d.missionId === missionId).map(documentRow)
    return { documents: sortDocuments(rows).slice(0, limit) }
  }

  const table = [['get', '/documents', listDocuments]]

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
