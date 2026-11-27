// Browser half of the conversation-files plugin (source). `node scripts/build.mjs`
// inlines the helpers and locale files into lib/client.js, the only file Timon
// serves. React and @timon/* come from the platform: never bundle them.
//
// The "Files (N)" button under the agent's messages opens the list of the
// mission's documents (phase B); the "Recent files" cockpit widget lists the
// documents of the latest missions, grouped by mission (phase C). In both, a
// row opens the document in an island (a window when no island can open) and
// the arrow downloads its source: one row, one opener, one downloader for both.
// Look: kit components, theme tokens in inline styles, no Tailwind class.
//
// Security (HANDOFF D4): a document is only ever shown by an iframe sandboxed
// with scripts and forms and nothing else, loading Timon's own document URL. Its
// HTML never enters this plugin's DOM: the download turns it into a Blob.
// Nothing that opens a portal of its own is drawn inside the AnchoredPopover
// (mission-tags D19): tooltips there are `title` attributes, and the window
// fallback opens once the popover has closed.

import React from 'react'
import {
  Tile,
  Input,
  MessageActionButton,
  AnchoredPopover,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  useChatMessage,
  useIslandContent,
  openInIsland,
  uiDocumentUrl,
  formatRelativeTime,
  createTranslator,
} from '@timon/ui'
import { sortDocuments, downloadOf, parseDocumentParams, statusKey, iconKindOf, filterDocuments, groupByMission, conversationPath } from './logic.js'
import en from '../locales/en.json' with { type: 'json' }
import fr from '../locales/fr.json' with { type: 'json' }

const t = createTranslator({ en, fr })
const h = React.createElement

const MUTED = 'hsl(var(--muted-foreground))'
const TOPIC = 'documents.changed'
/** Live changes of one mission are gathered for this long before reloading. */
export const DEBOUNCE_MS = 150
/** The sandbox of every document frame: scripts and forms, never the plugin's origin. */
export const FRAME_SANDBOX = 'allow-scripts allow-forms'
const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>'

// ---------------------------------------------------------------- icons

const FILE_PATHS = ['M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z', 'M14 2v4a2 2 0 0 0 2 2h4']
const KIND_PATHS = {
  md: ['M8 18v-5l2 2 2-2v5', 'M16 13v5', 'm14 16 2 2 2-2'],
  html: ['m10 13-2 2 2 2', 'm14 17 2-2-2-2'],
  data: ['M8 13h2', 'M14 13h2', 'M8 17h2', 'M14 17h2'],
  text: ['M10 9H8', 'M16 13H8', 'M16 17H8'],
  file: [],
}

function svg(size, paths) {
  return h(
    'svg',
    { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false', style: { flex: 'none' } },
    ...paths.map((d, i) => h('path', { key: i, d })),
  )
}

function fileIcon(size, kind = 'file') {
  return svg(size, [...FILE_PATHS, ...(KIND_PATHS[kind] ?? [])])
}

const downloadIcon = (size) => svg(size, ['M12 15V3', 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm7 10 5 5 5-5'])
const refreshIcon = (size) => svg(size, ['M21 12a9 9 0 1 1-3-6.7L21 8', 'M21 3v5h-5'])

// ---------------------------------------------------------------- styles

const S = {
  list: { display: 'flex', flexDirection: 'column', padding: 4, gap: 1 },
  row: { display: 'flex', alignItems: 'center', gap: 2, borderRadius: 6 },
  open: {
    display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, padding: '6px 6px', border: 0, borderRadius: 6,
    background: 'transparent', color: 'inherit', font: 'inherit', fontSize: 13, textAlign: 'left', cursor: 'pointer',
  },
  name: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  time: { flex: 'none', fontSize: 11, color: MUTED, whiteSpace: 'nowrap' },
  icon: {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none', width: 26, height: 26, padding: 0,
    border: 0, borderRadius: 6, background: 'transparent', color: MUTED, cursor: 'pointer',
  },
  note: { margin: 0, padding: '6px 8px', fontSize: 12, color: MUTED },
  alert: { margin: 0, padding: '6px 8px', fontSize: 12, color: 'hsl(var(--destructive))' },
  view: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, width: '100%' },
  header: { display: 'flex', alignItems: 'center', gap: 8, padding: '6px 10px', borderBottom: '1px solid hsl(var(--border))', fontSize: 13, flex: 'none' },
  title: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 },
  frame: { border: 0, width: '100%', flex: 1, minHeight: 0, display: 'block', background: 'hsl(var(--background))' },
  // The widget: one column that holds in 240 px (every line can shrink, names ellipsize).
  widget: { display: 'flex', flexDirection: 'column', gap: 6, height: '100%', minHeight: 0, minWidth: 0, padding: '0 6px 6px' },
  search: { height: 28, fontSize: 12, padding: '0 8px', width: '100%', minWidth: 0, boxSizing: 'border-box' },
  groups: { display: 'flex', flexDirection: 'column', gap: 8, flex: 1, minHeight: 0, overflowY: 'auto', margin: '0 -4px' },
  group: { display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 },
  mission: {
    display: 'block', width: '100%', minWidth: 0, padding: '2px 6px', border: 0, borderRadius: 4, background: 'transparent',
    color: MUTED, font: 'inherit', fontSize: 11, fontWeight: 600, textAlign: 'left', cursor: 'pointer',
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
  },
}

const BADGE_TONE = {
  answered: 'hsl(var(--primary))',
  pending: 'hsl(var(--foreground))',
  expired: 'hsl(var(--destructive))',
  dismissed: MUTED,
}

function StatusBadge({ row }) {
  const key = statusKey(row)
  if (!key) return null
  const tone = BADGE_TONE[key]
  return h(
    'span',
    { style: { flex: 'none', fontSize: 10, lineHeight: '16px', padding: '0 6px', borderRadius: 999, border: `1px solid ${tone}`, color: tone, whiteSpace: 'nowrap' } },
    t(`status.${key}`),
  )
}

// ---------------------------------------------------------------- data

/**
 * The documents of each mission, shared by every button of a conversation: one
 * request per mission however many agent messages it shows, refreshed when the
 * host signals a change on that mission. A failed reload keeps the last list
 * and raises `error`. `load` joins a request in flight (buttons mounting
 * together); `refresh` runs one more after it, as the change it reports may
 * have landed after that request was answered.
 */
export function createMissionDocuments(call) {
  const entries = new Map()
  const entry = (id) => {
    let e = entries.get(id)
    if (!e) {
      e = { value: null, error: false, listeners: new Set(), loading: null, again: false }
      entries.set(id, e)
    }
    return e
  }
  const api = {
    get: (id) => entry(id).value,
    error: (id) => entry(id).error,
    subscribe(id, fn) {
      const e = entry(id)
      e.listeners.add(fn)
      return () => e.listeners.delete(fn)
    },
    load(id) {
      const e = entry(id)
      return e.loading ?? api.refresh(id)
    },
    refresh(id) {
      const e = entry(id)
      if (e.loading) {
        e.again = true
        return e.loading
      }
      e.loading = (async () => {
        try {
          const body = await call(`documents?mission=${encodeURIComponent(id)}`)
          e.value = sortDocuments(Array.isArray(body?.documents) ? body.documents : [])
          e.error = false
        } catch {
          e.value = e.value ?? []
          e.error = true
        } finally {
          e.loading = null
        }
        e.listeners.forEach((fn) => fn(e.value))
        if (e.again) {
          e.again = false
          return api.refresh(id)
        }
        return e.value
      })()
      return e.loading
    },
    known: () => [...entries.keys()],
  }
  return api
}

/**
 * Calls `fn(key)` once per key, `ms` after the last `schedule(key)` for it:
 * a burst of changes on one mission reloads it once.
 */
export function createDebouncer(fn, ms = DEBOUNCE_MS) {
  const timers = new Map()
  return {
    schedule(key) {
      clearTimeout(timers.get(key))
      timers.set(key, setTimeout(() => {
        timers.delete(key)
        fn(key)
      }, ms))
    },
    cancel() {
      for (const timer of timers.values()) clearTimeout(timer)
      timers.clear()
    },
  }
}

/**
 * Saves a document: its embedded source when it has one, else its HTML without
 * Timon's bootstrap (`downloadOf`). The text goes from the response to a Blob
 * and a temporary link: it never becomes part of the page.
 * `env` stands in for the browser in tests.
 */
export function createDownloader(env = globalThis) {
  return async function download(doc) {
    const res = await env.fetch(uiDocumentUrl(doc.id), { credentials: 'same-origin', cache: 'no-store' })
    if (!res.ok) throw new Error(String(res.status))
    const file = downloadOf(doc.title, await res.text())
    const url = env.URL.createObjectURL(new env.Blob([file.text], { type: file.type }))
    const link = env.document.createElement('a')
    link.href = url
    link.download = file.fileName
    link.rel = 'noopener'
    link.style.display = 'none'
    env.document.body.appendChild(link)
    try {
      link.click()
    } finally {
      link.remove()
      // Revoked once the browser has taken the file (an immediate revoke can cancel it).
      const timer = setTimeout(() => env.URL.revokeObjectURL(url), 10_000)
      timer?.unref?.()
    }
    return file
  }
}

// ---------------------------------------------------------------- entry point

/** @param {any} ctx  Timon ClientContext */
export function apply(ctx) {
  const pluginId = typeof ctx.id === 'string' && ctx.id ? ctx.id : 'conversation-files'
  async function call(path, init) {
    const res = await ctx.api(path, init)
    if (!res.ok) throw new Error(String(res.status))
    return res.json()
  }
  const docs = createMissionDocuments(call)
  const download = createDownloader()
  // Missions whose documents changed, for the open islands and windows.
  const changed = new Set()
  const debounce = createDebouncer((missionId) => {
    if (docs.known().includes(missionId)) void docs.refresh(missionId)
    changed.forEach((fn) => fn(missionId))
  })

  /** One document of the list: opens on click (Enter, Space), downloads from the arrow. */
  function DocumentRow({ row, onOpen, onDownload }) {
    const [hover, setHover] = React.useState(false)
    const downloadLabel = t('files.download', { name: row.name })
    return h(
      'div',
      { role: 'listitem', style: { ...S.row, background: hover ? 'hsl(var(--accent))' : 'transparent' }, onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false) },
      h(
        'button',
        { type: 'button', style: S.open, title: row.title || row.name, onClick: () => onOpen(row) },
        h('span', { style: { color: MUTED, display: 'inline-flex' } }, fileIcon(16, iconKindOf(row.ext))),
        h('span', { style: S.name }, row.name),
        h('span', { style: S.time }, row.created_at == null ? '' : formatRelativeTime(row.created_at)),
        h(StatusBadge, { row }),
      ),
      h('button', { type: 'button', style: S.icon, 'aria-label': downloadLabel, title: downloadLabel, onClick: () => onDownload(row) }, downloadIcon(14)),
    )
  }

  /** The panel of the button: one row per document of the mission. */
  function FilesList({ list, error, failed, onOpen, onDownload }) {
    return h(
      'div',
      { style: S.list },
      error ? h('p', { role: 'alert', style: S.alert }, t('files.unavailable')) : null,
      failed ? h('p', { role: 'alert', style: S.alert }, t('files.downloadFailed', { name: failed })) : null,
      h('div', { role: 'list', 'aria-label': t('files.title') }, ...list.map((row) => h(DocumentRow, { key: row.id, row, onOpen, onDownload }))),
    )
  }

  /**
   * A document on screen: a header (name, status, Download) over the sandboxed
   * frame of Timon's own document URL. Shared by the island and the window.
   */
  function DocumentView({ id, onName, showName = true }) {
    const [meta, setMeta] = React.useState(null) // null: loading; 'gone'; 'error'; or the row
    const [failed, setFailed] = React.useState(false)
    const [tick, setTick] = React.useState(0)
    const missionRef = React.useRef(null)
    React.useEffect(() => {
      let live = true
      call(`documents/${encodeURIComponent(id)}`)
        .then((body) => {
          if (!live) return
          const row = body && body.document && typeof body.document === 'object' ? body.document : null
          missionRef.current = row ? row.mission_id : null
          setMeta(row ?? 'error')
          if (row && onName) onName(row.name)
        })
        .catch((err) => live && setMeta(err && err.message === '404' ? 'gone' : 'error'))
      return () => {
        live = false
      }
    }, [id, tick])
    React.useEffect(() => {
      const fn = (missionId) => missionId === missionRef.current && setTick((n) => n + 1)
      changed.add(fn)
      return () => changed.delete(fn)
    }, [id])

    if (meta === 'gone') return h('p', { role: 'status', style: S.note }, t('island.gone'))
    if (meta === 'error') return h('p', { role: 'alert', style: S.alert }, t('files.unavailable'))
    if (meta === null) return h('p', { role: 'status', style: S.note }, t('island.loading'))
    const label = t('files.download', { name: meta.name })
    return h(
      'div',
      { style: S.view },
      h(
        'div',
        { style: S.header },
        h('span', { style: { color: MUTED, display: 'inline-flex' } }, fileIcon(16, iconKindOf(meta.ext))),
        showName ? h('span', { style: S.title, title: meta.title || meta.name }, meta.name) : h('span', { style: { flex: 1 } }),
        h(StatusBadge, { row: meta }),
        h(
          'button',
          {
            type: 'button', style: S.icon, 'aria-label': label, title: label,
            onClick: () => {
              setFailed(false)
              download(meta).catch(() => setFailed(true))
            },
          },
          downloadIcon(14),
        ),
      ),
      failed ? h('p', { role: 'alert', style: S.alert }, t('files.downloadFailed', { name: meta.name })) : null,
      // Never the plugin's origin, never inline HTML: Timon's URL, which adds its own CSP sandbox.
      h('iframe', { key: id, sandbox: FRAME_SANDBOX, src: uiDocumentUrl(id), title: meta.name, referrerPolicy: 'no-referrer', style: S.frame }),
    )
  }

  /** The `document` island content: `{ id }` validated by `parseDocumentParams`. */
  function DocumentIsland() {
    const { params, setTitle } = useIslandContent()
    const id = params && params.id
    if (!id) return h('p', { role: 'status', style: S.note }, t('island.gone'))
    return h(DocumentView, { id, onName: (name) => setTitle?.(name) })
  }

  /** The window fallback of the island: the same view, in a kit Dialog. */
  function DocumentWindow({ row, onClose }) {
    return h(
      Dialog,
      { open: Boolean(row), onOpenChange: (next) => !next && onClose() },
      row
        ? h(
            DialogContent,
            { style: { width: 'min(960px, 94vw)', maxWidth: 'min(960px, 94vw)', height: 'min(80vh, 900px)', display: 'flex', flexDirection: 'column', gap: 8, padding: 12 } },
            h(DialogHeader, null, h(DialogTitle, { style: { fontSize: 14, paddingRight: 24, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, row.name)),
            h('div', { style: { flex: 1, minHeight: 0, display: 'flex' } }, h(DocumentView, { id: row.id, showName: false })),
          )
        : null,
    )
  }

  /**
   * Opening and saving a document, shared by the button's popover and the
   * widget. `open` tries an island on the right; when Timon cannot open one
   * (narrow view, limits) the window opens on the next tick, so a popover that
   * closes first is gone by then (D16). `windowElement` is drawn by the caller,
   * never inside a popover.
   */
  function useDocumentActions() {
    const [windowed, setWindowed] = React.useState(null)
    const [failed, setFailed] = React.useState(null)
    function open(row) {
      let opened = false
      try {
        opened = openInIsland({ type: `${pluginId}:document`, params: { id: row.id } }, { edge: 'right' }) !== false
      } catch {
        opened = false
      }
      if (!opened) setTimeout(() => setWindowed(row), 0)
      return opened
    }
    function save(row) {
      setFailed(null)
      download(row).catch(() => setFailed(row.name))
    }
    return {
      open,
      save,
      failed,
      clearFailed: () => setFailed(null),
      windowed,
      windowElement: h(DocumentWindow, { row: windowed, onClose: () => setWindowed(null) }),
    }
  }

  /** "Files (N)" under the agent's messages; hidden while the mission has none. */
  function FilesButton() {
    const message = useChatMessage()
    const missionId = message && message.role === 'agent' ? message.missionId : null
    // The list is the first state: the load test seeds it.
    const [list, setList] = React.useState(() => (missionId ? docs.get(missionId) : null))
    const [error, setError] = React.useState(false)
    const [open, setOpen] = React.useState(false)
    const actions = useDocumentActions()
    const anchor = React.useRef(null)
    React.useEffect(() => {
      if (!missionId) return undefined
      const stop = docs.subscribe(missionId, (value) => {
        setList(value)
        setError(docs.error(missionId))
      })
      if (docs.get(missionId) === null) void docs.load(missionId)
      else setList(docs.get(missionId))
      return stop
    }, [missionId])

    const hasFiles = Array.isArray(list) && list.length > 0
    if (!missionId || (!hasFiles && !actions.windowed)) return null

    function openDocument(row) {
      // The popover closes first; a window, if any, opens after it, never inside it.
      setOpen(false)
      actions.open(row)
    }

    return h(
      React.Fragment,
      null,
      hasFiles
        ? h(
            'span',
            { ref: anchor, style: { display: 'inline-flex' } },
            h(
              MessageActionButton,
              {
                label: t('chat.files', { count: list.length }),
                pressed: open,
                onClick: () => {
                  if (!open) {
                    actions.clearFailed()
                    void docs.refresh(missionId)
                  }
                  setOpen((v) => !v)
                },
              },
              fileIcon(16),
            ),
          )
        : null,
      hasFiles
        ? h(
            AnchoredPopover,
            { open, onClose: () => setOpen(false), anchorRef: anchor, placement: 'below', width: 240, maxHeight: 360, label: t('files.title'), sheet: true },
            h(FilesList, { list, error, failed: actions.failed, onOpen: openDocument, onDownload: actions.save }),
          )
        : null,
      actions.windowElement,
    )
  }

  /** A search box of the kit: compact; Escape empties it (and only then is kept from the host). */
  function SearchField({ value, onChange }) {
    return h(Input, {
      type: 'search',
      value,
      placeholder: t('widget.searchPlaceholder'),
      'aria-label': t('widget.search'),
      autoComplete: 'off',
      spellCheck: false,
      onChange: (e) => onChange(e.target.value),
      onKeyDown: (e) => {
        if (e.key === 'Escape' && value) {
          e.preventDefault()
          e.stopPropagation?.()
          onChange('')
        }
      },
      style: S.search,
    })
  }

  /** One mission of the widget: its title (opens the conversation), then its files. */
  function MissionGroup({ group, onOpen, onDownload, onNavigate }) {
    const title = group.missionTitle || t('widget.untitled')
    const label = t('widget.openConversation', { title })
    return h(
      'section',
      { style: S.group, 'aria-label': title },
      h('button', { type: 'button', style: S.mission, title: label, 'aria-label': label, onClick: () => onNavigate(group.missionId) }, title),
      h('div', { role: 'list', 'aria-label': title }, ...group.documents.map((row) => h(DocumentRow, { key: row.id, row, onOpen, onDownload }))),
    )
  }

  /**
   * "Recent files": the documents of the latest missions, grouped by mission,
   * the mission with the newest document first. One `GET /recent` per load,
   * reloaded on a live change (debounced) or the refresh button.
   * `handle` from API 17, `poignee` before: the island's drag handle and menu.
   */
  function RecentFilesWidget({ className, handle, poignee }) {
    const [rows, setRows] = React.useState(null) // null while the first load runs
    const [error, setError] = React.useState(false)
    const [query, setQuery] = React.useState('')
    const [tick, setTick] = React.useState(0)
    const latest = React.useRef(0)
    const actions = useDocumentActions()
    React.useEffect(() => {
      const mine = ++latest.current
      call('recent')
        .then((body) => {
          if (mine !== latest.current) return
          setRows(Array.isArray(body?.documents) ? body.documents : [])
          setError(false)
        })
        .catch(() => {
          if (mine !== latest.current) return
          setRows((cur) => cur ?? [])
          setError(true)
        })
    }, [tick])
    React.useEffect(() => {
      const fn = () => setTick((n) => n + 1)
      recentListeners.add(fn)
      return () => recentListeners.delete(fn)
    }, [])

    const groups = rows ? groupByMission(filterDocuments(rows, query)) : []
    const navigate = (missionId) => typeof ctx.navigate === 'function' && ctx.navigate(conversationPath(missionId))
    const refreshLabel = t('widget.refresh')
    const head = h(
      React.Fragment,
      null,
      h('button', { type: 'button', style: S.icon, 'aria-label': refreshLabel, title: refreshLabel, onClick: () => setTick((n) => n + 1) }, refreshIcon(14)),
      handle ?? poignee ?? null,
    )

    let body
    if (rows === null) body = h('p', { role: 'status', style: S.note }, t('widget.loading'))
    else if (rows.length === 0) body = error ? null : h('p', { role: 'status', style: S.note }, t('widget.empty'))
    else if (groups.length === 0) body = h('p', { role: 'status', style: S.note }, t('widget.noMatch', { query: query.trim() }))
    else body = h('div', { style: S.groups }, ...groups.map((group) => h(MissionGroup, { key: group.missionId, group, onOpen: actions.open, onDownload: actions.save, onNavigate: navigate })))

    return h(
      Tile,
      { title: t('widget.title'), actions: head, className },
      h(
        'div',
        { style: S.widget },
        rows && rows.length ? h(SearchField, { value: query, onChange: setQuery }) : null,
        error ? h('p', { role: 'alert', style: S.alert }, t('files.unavailable')) : null,
        actions.failed ? h('p', { role: 'alert', style: S.alert }, t('files.downloadFailed', { name: actions.failed })) : null,
        body,
      ),
      actions.windowElement,
    )
  }

  // The open widgets reload once per burst of changes, whatever the missions.
  const recentListeners = new Set()
  const recentDebounce = createDebouncer(() => recentListeners.forEach((fn) => fn()))

  const stopLive = ctx.realtime?.subscribe
    ? ctx.realtime.subscribe(TOPIC, (payload) => {
        const id = payload && typeof payload.missionId === 'string' ? payload.missionId : null
        if (!id) return
        debounce.schedule(id)
        recentDebounce.schedule('recent')
      })
    : null

  const disposers = [
    ctx.slots.register(
      {
        slot: 'cockpit.widget',
        widget: { title: t('widget.title'), description: t('widget.description'), icon: ICON, frame: 'none', minHeight: 160 },
      },
      RecentFilesWidget,
    ),
    ctx.slots.register({ slot: 'chat.message.action' }, FilesButton),
    ctx.slots.register(
      {
        slot: 'island.content',
        key: 'document',
        island: {
          title: t('island.title'),
          icon: ICON,
          parseParams: parseDocumentParams,
          params: { id: { type: 'string', required: true, maxLength: 36, description: 'Id (UUID) of a document shown in a conversation' } },
          singletonBy: 'id',
          minWidth: 320,
          minHeight: 240,
        },
      },
      DocumentIsland,
    ),
  ]
  return () => {
    disposers.forEach((d) => typeof d === 'function' && d())
    if (typeof stopLive === 'function') stopLive()
    debounce.cancel()
    recentDebounce.cancel()
    changed.clear()
    recentListeners.clear()
  }
}
