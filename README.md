# Conversation files — Timon plugin

Lists the files that only live in a Timon conversation (the HTML documents an agent shows with
`ui_render`), opens them in an island, and downloads their source. No change to Timon itself.

> Status: early version (0.1, phase A of 3). The host route and the live updates are in place; the
> **Files** button under the agent's messages only shows the count, and the **Recent files** widget
> says what is coming. Plan and progress: [HANDOFF.md](HANDOFF.md) (in French).

## What it will do

- **Files (N)** under each message of the agent, hidden while the conversation has none: a narrow
  list of the conversation's documents (name, time, answered / waiting / closed), each opening in an
  island and downloadable.
- **Recent files**, a cockpit widget: the documents of your latest missions, grouped by mission.

## File names

A document's title gives its file name: `name.ext — description` (an em or en dash between blanks)
downloads as `name.ext`. A title without an extension downloads as `.html`, the format Timon stores.
Characters no file system accepts become `-`.

Download gives the page's embedded source when it has one — a
`<script type="text/markdown" id="source">…</script>` block (any `text/*` type but JavaScript; write
`</script` inside it as `<\/script`) — under the title's name (`.md` when the title names no
extension). Otherwise it gives the page itself, without the small script Timon adds to it.

## Permissions

| Permission | Why |
| --- | --- |
| `ui-documents:read` | List the documents of a conversation you can see: title, status, origin and dates, never their HTML nor an answer. |
| `missions:read` | Check that a mission is yours before listing its documents, so another account's mission answers `404`. The plugin never reads a mission's prompt, summary or conversation. |
| `events:subscribe` | Hear documents being shown, answered or closed (`ui_document_created`, `ui_document_resolved`). |
| `realtime:publish` | Tell your own open tabs that a conversation's files changed (the mission id only), so the count updates by itself. |

None is sensitive. No storage, no outbound network, no program run on the host, no secret. The
document's page is only ever loaded in a sandboxed frame (`allow-scripts allow-forms`, never
`allow-same-origin`), from Timon's own document address.

## Routes

Mounted by Timon under `/api/plugins/conversation-files/`, for a signed-in account only.

| Method and path | Query | Answer |
| --- | --- | --- |
| `GET /documents` | `?mission=<id>&limit=n` (`limit` 1–50, default 50) | `{ documents: [{ id, title, status, origin: { kind, id }, created_at, updated_at, name, ext }] }`, newest first |

`status` is Timon's: `shown`, `pending` (waiting for an answer), `answered`, `dismissed`. `updated_at`
is the time it was answered or closed, else `created_at` (milliseconds). `name` and `ext` come from the
title (see above). A mission that is not yours, or no longer exists, answers `404`; no signed-in
account, `401`; a missing or malformed `mission` or `limit`, `400`; documents turned off in Timon,
`503`. Errors are `{ error, code }`, `error` being an English sentence.

## Install

```bash
npm pack                                  # builds timon-plugin-conversation-files-<version>.tgz
timon plugin add ./timon-plugin-conversation-files-<version>.tgz
timon plugin list                         # conversation-files must be `active`
```

An unsigned package only loads where `developer.unsignedPlugins` is on in the operator's
`timon.config.json`.

## Development

Tests run on Node's own test runner, no dependency install:

```bash
node --test "test/*.test.mjs"
```

The browser half is written in `src/` (+ `locales/`) and built into `lib/client.js`, the only file
Timon serves; the pure helpers of `src/logic.js` are also copied to `lib/logic.js` for the host half.
After editing either, run `node scripts/build.mjs`; a test fails when `lib/` is stale.

`scripts/dev-install.sh` installs this folder into the dev instance of the sibling `mission-tags`
plugin (`~/.timon-dev/mission-tags`, daemon on 3210, interface on 3220). It never starts a daemon:
start it with `sh ../mission-tags/scripts/dev-instance.sh start`.

Licence: MIT.
