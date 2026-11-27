// Pure helpers of the conversation-files plugin, shared by both halves:
// `node scripts/build.mjs` inlines them into lib/client.js (browser) and
// copies them to lib/logic.js (host). No import, no DOM, no Node API.

/** Extension given to a document whose title names none: Timon stores HTML. */
export const DEFAULT_EXT = 'html'
/** Longest file name offered to the browser, extension included. */
export const NAME_MAX = 120

// The separator of the title convention `name.ext — description`: an em or en
// dash between blanks (or opening the title: no name then). A bare hyphen is
// too common inside names to split on.
const SEPARATOR = /(?:^|\s+)[—–]\s+/
// An extension: 1 to 10 letters or digits, at least one letter (`v1.2` is no extension).
const EXTENSION = /\.([A-Za-z0-9]{1,10})$/
// Forbidden in a file name on Windows, macOS or Linux, plus control characters.
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u001f\u007f<>:"/\\|?*]/g
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

/**
 * `supertest.md — the plan` → `{ base: 'supertest', ext: 'md', name: 'supertest.md',
 * description: 'the plan', explicit: true }`. Without an extension in the head,
 * `ext` is `html` and `explicit` false. Never throws: an empty or odd title
 * gives `document.html`.
 */
export function parseTitle(title) {
  const text = typeof title === 'string' ? title.trim() : ''
  const cut = SEPARATOR.exec(text)
  const head = (cut ? text.slice(0, cut.index) : text).trim()
  const description = cut ? text.slice(cut.index + cut[0].length).trim() : ''
  const found = EXTENSION.exec(head)
  const ext = found && /[A-Za-z]/.test(found[1]) ? found[1].toLowerCase() : null
  const rawBase = ext ? head.slice(0, -found[0].length) : head
  const base = safeBase(rawBase, ext ?? DEFAULT_EXT)
  const finalExt = ext ?? DEFAULT_EXT
  return { base, ext: finalExt, name: `${base}.${finalExt}`, description, explicit: ext !== null }
}

/**
 * A base name any file system accepts: forbidden characters become `-`,
 * blanks collapse, no leading dot (hidden file) nor trailing dot or blank
 * (Windows), no reserved device name, short enough to keep `.ext`.
 */
export function safeBase(raw, ext = DEFAULT_EXT) {
  let base = String(raw ?? '')
    .normalize('NFC')
    .replace(FORBIDDEN, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s-]+/, '')
    .replace(/[.\s]+$/, '')
  if (RESERVED.test(base)) base = `_${base}`
  const room = NAME_MAX - 1 - String(ext).length
  if (base.length > room) base = base.slice(0, room).replace(/[.\s]+$/, '')
  return base || 'document'
}

/** `name.ext` safe for a download: `safeFileName('a/b.md')` → `a-b.md`. */
export function safeFileName(name) {
  const parsed = parseTitle(name)
  return parsed.name
}

/** Newest first; equal times keep a stable order by id. Returns a new array. */
export function sortDocuments(documents) {
  return [...documents].sort((a, b) => {
    const d = (Number(b.created_at) || 0) - (Number(a.created_at) || 0)
    if (d !== 0) return d
    return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0
  })
}

// <script ... id="source" ... type="text/markdown" ...> in any attribute order,
// quotes double, single or none. The content of a script is raw text: the
// first `</script` ends it, so a writer escapes it as `<\/script`.
const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi

function attribute(attrs, name) {
  const re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i')
  const m = re.exec(attrs)
  return m ? (m[1] ?? m[2] ?? m[3]) : null
}

/**
 * The raw source an agent embedded in its page, `<script type="text/markdown"
 * id="source">…</script>` (any `text/*` type but JavaScript), or null. One
 * leading line break and the indentation before the closing tag are dropped;
 * `<\/script` is given back as `</script`.
 */
export function extractSource(html) {
  if (typeof html !== 'string') return null
  SCRIPT.lastIndex = 0
  for (let m = SCRIPT.exec(html); m; m = SCRIPT.exec(html)) {
    if (attribute(m[1], 'id') !== 'source') continue
    const type = (attribute(m[1], 'type') ?? '').trim().toLowerCase()
    if (!/^text\/[a-z0-9.+-]+$/.test(type) || type === 'text/javascript') continue
    const text = m[2].replace(/^\r?\n/, '').replace(/\r?\n[ \t]*$/, '').replace(/<\\\/script/gi, '</script')
    return { type, text }
  }
  return null
}

// What Timon injects in a `bridge: 'timon'` document (orchestrator
// `ui-documents/model.ts`, `injectBootstrap`): `<script>(function () {…})();</script>`
// right after the doctype (BOM and blanks allowed before it), else first.
const DOCTYPE = /^(﻿?\s*<!doctype[^>]*>)/i
const BOOTSTRAP_START = '<script>(function () {'
const BOOTSTRAP_MARK = "appInfo: { name: 'timon-document'"

/**
 * The document as its author wrote it: Timon's bootstrap removed when it is
 * recognised at the exact place Timon puts it, with its own marker inside.
 * Anything else is left untouched (`stripped: false`).
 */
export function stripBootstrap(html) {
  if (typeof html !== 'string') return { html: '', stripped: false }
  const doctype = DOCTYPE.exec(html)
  const at = doctype ? doctype[1].length : 0
  const rest = html.slice(at)
  if (!rest.startsWith(BOOTSTRAP_START)) return { html, stripped: false }
  const end = rest.indexOf('</script>')
  if (end < 0 || !rest.slice(0, end).includes(BOOTSTRAP_MARK)) return { html, stripped: false }
  return { html: html.slice(0, at) + rest.slice(end + '</script>'.length), stripped: true }
}

const MIME = { md: 'text/markdown', markdown: 'text/markdown', txt: 'text/plain', csv: 'text/csv', json: 'application/json', html: 'text/html', htm: 'text/html' }

/**
 * What the Download button saves for a document titled `title` whose HTML is
 * `html`: the embedded source under the title's name (`.md` when the title
 * names no extension), else the HTML without Timon's bootstrap, ending in
 * `.html`.
 */
export function downloadOf(title, html) {
  const parsed = parseTitle(title)
  const source = extractSource(html)
  if (source) {
    const ext = parsed.explicit ? parsed.ext : source.type === 'text/markdown' ? 'md' : 'txt'
    return { fileName: `${safeBase(parsed.base, ext)}.${ext}`, type: `${source.type};charset=utf-8`, text: source.text, from: 'source' }
  }
  const page = stripBootstrap(html)
  const isHtml = parsed.ext === 'html' || parsed.ext === 'htm'
  const fileName = isHtml ? parsed.name : `${parsed.name}.html`
  return { fileName, type: 'text/html;charset=utf-8', text: page.html, from: page.stripped ? 'html-stripped' : 'html' }
}

/** MIME type of an extension, for an icon or a download; `application/octet-stream` when unknown. */
export function mimeOf(ext) {
  return MIME[String(ext).toLowerCase()] ?? 'application/octet-stream'
}

/** A Timon document id: a UUID (Timon lower-cases it before reading). */
const DOCUMENT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isDocumentId(id) {
  return typeof id === 'string' && DOCUMENT_ID.test(id)
}

/**
 * `parseParams` of the `document` island content: a flat `{ id }` holding a
 * document UUID, lower-cased; anything else is refused (null).
 */
export function parseDocumentParams(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  return isDocumentId(raw.id) ? { id: raw.id.toLowerCase() } : null
}

/**
 * Whether a pending document can no longer get its answer through: Timon only
 * delivers an answer to an agent whose mission still runs (`agentStillListening`).
 * Only an agent's document qualifies (a plugin's form gets its answer whatever
 * the mission does); an unknown mission status says nothing.
 */
export function isExpired(doc, missionStatus) {
  if (!doc || doc.status !== 'pending') return false
  if (!doc.origin || doc.origin.kind !== 'agent') return false
  return typeof missionStatus === 'string' && missionStatus !== '' && missionStatus !== 'running'
}

/**
 * The badge of a row: `answered`, `pending`, `expired`, `dismissed`, or null
 * for a document only shown (and any status Timon may add later).
 */
export function statusKey(row) {
  if (!row) return null
  if (row.status === 'pending') return row.expired ? 'expired' : 'pending'
  return row.status === 'answered' || row.status === 'dismissed' ? row.status : null
}

/** Which icon a row draws: `md`, `html`, `data` (csv, json), `text` (txt) or `file`. */
export function iconKindOf(ext) {
  const e = String(ext ?? '').toLowerCase()
  if (e === 'md' || e === 'markdown') return 'md'
  if (e === 'html' || e === 'htm') return 'html'
  if (e === 'csv' || e === 'json' || e === 'tsv') return 'data'
  if (e === 'txt') return 'text'
  return 'file'
}

/**
 * One row of `GET /documents`: the fields the browser half shows. `updated_at`
 * is the resolution time once answered or dismissed, else the creation time.
 * `expired` needs the mission's status (`isExpired`).
 */
export function documentRow(doc, missionStatus) {
  const parsed = parseTitle(doc.title)
  const createdAt = Number.isFinite(doc.createdAt) ? doc.createdAt : null
  const resolvedAt = Number.isFinite(doc.resolvedAt) ? doc.resolvedAt : null
  const origin = doc.origin && typeof doc.origin === 'object'
    ? { kind: String(doc.origin.kind ?? ''), id: doc.origin.id == null ? null : String(doc.origin.id) }
    : { kind: '', id: null }
  const status = typeof doc.status === 'string' ? doc.status : 'shown'
  return {
    id: String(doc.id),
    title: typeof doc.title === 'string' ? doc.title : '',
    status,
    expired: isExpired({ status, origin }, missionStatus),
    origin,
    created_at: createdAt,
    updated_at: resolvedAt ?? createdAt,
    name: parsed.name,
    ext: parsed.ext,
  }
}

// ---------------------------------------------------------------- recent files (phase C)

/**
 * The text a search compares: lower case, accents dropped (`Résumé` → `resume`),
 * blanks collapsed. Never throws.
 */
export function foldText(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * The rows whose file name or title holds `query`, ignoring case and accents.
 * An empty query keeps every row. Returns a new array, order kept.
 */
export function filterDocuments(rows, query) {
  const q = foldText(query)
  const list = Array.isArray(rows) ? rows.filter(Boolean) : []
  if (!q) return list
  return list.filter((row) => foldText(row.name).includes(q) || foldText(row.title).includes(q))
}

/**
 * Rows of `GET /recent` grouped by mission: `[{ missionId, missionTitle,
 * latest, documents }]`, the mission with the newest document first, each
 * mission's documents newest first. A row without a mission is dropped.
 */
export function groupByMission(rows) {
  const groups = new Map()
  for (const row of sortDocuments(Array.isArray(rows) ? rows.filter(Boolean) : [])) {
    const id = typeof row.mission_id === 'string' && row.mission_id ? row.mission_id : null
    if (!id) continue
    let g = groups.get(id)
    if (!g) {
      // Rows come newest first: a group's first row is its newest, and the Map keeps that order.
      g = { missionId: id, missionTitle: null, latest: Number(row.created_at) || 0, documents: [] }
      groups.set(id, g)
    }
    if (!g.missionTitle && typeof row.mission_title === 'string' && row.mission_title.trim()) g.missionTitle = row.mission_title.trim()
    g.documents.push(row)
  }
  return [...groups.values()]
}

/** The app path of a mission's conversation. */
export function conversationPath(missionId) {
  return `/chat?mission=${encodeURIComponent(String(missionId))}`
}
