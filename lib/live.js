// Live updates: when a document appears in a conversation or is answered or
// closed, tell the owner's open tabs to read the list again. The browser half
// cannot hear `ui_document_*` itself (host-only events), so the host relays an
// invalidation: the mission id, never the document.

export const TOPIC = 'documents.changed'
export const KINDS = ['ui_document_created', 'ui_document_resolved']

export function createLive({ user, realtime, log }) {
  function relay(ev) {
    // Timon runs the handler in the identity of the mission's owner; a job
    // identity (the plugin's own missions) has no account to tell.
    const ownerUserId = user()?.id
    const missionId = ev?.document?.missionId
    if (typeof ownerUserId !== 'string' || !ownerUserId || typeof missionId !== 'string') return
    try {
      realtime.publish(TOPIC, { missionId }, { ownerUserId })
    } catch (err) {
      log?.error?.('conversation-files: live update failed', err)
    }
  }

  return {
    relay,
    register(events) {
      return KINDS.map((kind) => events.on(kind, relay))
    },
  }
}
