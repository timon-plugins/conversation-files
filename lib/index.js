// Host half of the conversation-files plugin, run by the Timon daemon.

import { createHandlers } from './routes.js'
import { createLive } from './live.js'

export const name = 'conversation-files'

/** @param {any} ctx  Timon PluginContext (apiVersion 15) */
export function apply(ctx) {
  // Read per request / per event: the plugin loads once, the caller changes on every call.
  const user = () => ctx.user()
  createHandlers({ user, missions: ctx.missions, documents: ctx.ui.documents, log: ctx.log }).mount(ctx.router())
  createLive({ user, realtime: ctx.realtime, log: ctx.log }).register(ctx.events)
}
