// Browser half of the conversation-files plugin (source). `node scripts/build.mjs`
// inlines the helpers and locale files into lib/client.js, the only file Timon
// serves. React and @timon/* come from the platform: never bundle them.
//
// Phase A: both slots are registered with a provisional rendering. The real
// button (popover, open, download) is phase B, the widget phase C: see HANDOFF.md.
// Look: kit components, theme tokens in inline styles, no Tailwind class.

import React from 'react'
import { Tile, MessageActionButton, useChatMessage, createTranslator } from '@timon/ui'
import { sortDocuments } from './logic.js'
import en from '../locales/en.json' with { type: 'json' }
import fr from '../locales/fr.json' with { type: 'json' }

const t = createTranslator({ en, fr })
const h = React.createElement

const MUTED = 'hsl(var(--muted-foreground))'
const TOPIC = 'documents.changed'
const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/></svg>'

function fileIcon(size) {
  return h(
    'svg',
    { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, style: { flex: 'none' } },
    h('path', { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z' }),
    h('path', { d: 'M14 2v4a2 2 0 0 0 2 2h4' }),
  )
}

/**
 * The documents of each mission, shared by every button of a conversation: one
 * request per mission however many agent messages it shows, refreshed when the
 * host signals a change on that mission.
 */
export function createMissionDocuments(call) {
  const entries = new Map()
  const entry = (id) => {
    let e = entries.get(id)
    if (!e) {
      e = { value: null, listeners: new Set(), loading: null }
      entries.set(id, e)
    }
    return e
  }
  return {
    get: (id) => entry(id).value,
    subscribe(id, fn) {
      const e = entry(id)
      e.listeners.add(fn)
      return () => e.listeners.delete(fn)
    },
    refresh(id) {
      const e = entry(id)
      if (e.loading) return e.loading
      e.loading = (async () => {
        try {
          const body = await call(`documents?mission=${encodeURIComponent(id)}`)
          e.value = sortDocuments(Array.isArray(body?.documents) ? body.documents : [])
        } catch {
          e.value = e.value ?? []
        } finally {
          e.loading = null
        }
        e.listeners.forEach((fn) => fn(e.value))
        return e.value
      })()
      return e.loading
    },
    known: () => [...entries.keys()],
  }
}

/** @param {any} ctx  Timon ClientContext */
export function apply(ctx) {
  async function call(path, init) {
    const res = await ctx.api(path, init)
    if (!res.ok) throw new Error(String(res.status))
    return res.json()
  }
  const docs = createMissionDocuments(call)

  // Provisional (phase A): the count of the mission's files, under the agent's
  // messages only, hidden while there is none. Phase B opens the list.
  function FilesButton() {
    const message = useChatMessage()
    const missionId = message && message.role === 'agent' ? message.missionId : null
    const [list, setList] = React.useState(() => (missionId ? docs.get(missionId) : null))
    React.useEffect(() => {
      if (!missionId) return undefined
      const stop = docs.subscribe(missionId, setList)
      if (docs.get(missionId) === null) void docs.refresh(missionId)
      else setList(docs.get(missionId))
      return stop
    }, [missionId])
    if (!missionId || !Array.isArray(list) || list.length === 0) return null
    return h(MessageActionButton, { label: t('chat.files', { count: list.length }), onClick: () => {} }, fileIcon(16))
  }

  // Provisional (phase C builds the list): the widget says what is coming.
  function RecentFilesWidget({ className, handle, poignee }) {
    return h(
      Tile,
      { title: t('widget.title'), actions: handle ?? poignee, className },
      h('p', { style: { margin: 0, padding: '8px 10px', fontSize: 12, color: MUTED } }, t('widget.soon')),
    )
  }

  const stopLive = ctx.realtime?.subscribe
    ? ctx.realtime.subscribe(TOPIC, (payload) => {
        const id = payload && typeof payload.missionId === 'string' ? payload.missionId : null
        if (id && docs.known().includes(id)) void docs.refresh(id)
      })
    : null

  const disposers = [
    ctx.slots.register(
      {
        slot: 'cockpit.widget',
        widget: { title: t('widget.title'), description: t('widget.description'), icon: ICON, frame: 'none', minHeight: 120 },
      },
      RecentFilesWidget,
    ),
    ctx.slots.register({ slot: 'chat.message.action' }, FilesButton),
  ]
  return () => {
    disposers.forEach((d) => typeof d === 'function' && d())
    if (typeof stopLive === 'function') stopLive()
  }
}
