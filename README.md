# Conversation files — Timon plugin

Some files only exist inside a Timon conversation: the HTML documents an agent shows with
`ui_render` are never written to disk. This plugin lists them, opens them on their own, and downloads
their source. It changes nothing in Timon itself.

Version 0.1. Plan and progress, in French: [HANDOFF.md](HANDOFF.md).

## What it does

- **Files (N)**, under each message of the agent (never under yours), hidden while the conversation
  has no document. It opens a narrow list of that conversation's documents, newest first: an icon for
  the format, the file name (full title on hover), the time, and a badge when an answer is involved:
  *pending*, *answered*, *expired* (still waiting, but the mission has ended, so an answer would no
  longer reach the agent), *closed*.
- **Open**: a row opens the document in an island on the right of the screen, one tab per document.
  When Timon cannot open an island (narrow view, island or tab limit reached) it opens in a window
  instead. Either way the page loads in a sandboxed frame from Timon's own document address. It is
  there to **read**: a form is still answered in its card in the chat, where its answer belongs.
- **Download** (the arrow of a row, or of the island's header): the page's embedded source when it
  has one (see [File names](#file-names)), otherwise the page itself, without the small script Timon
  adds to it.
- **Recent files**, a cockpit widget: the documents of your latest missions, grouped by mission, the
  mission with the newest document first. Click a mission's title to go to its conversation, and a
  file to open it. A search box filters by file name and title, ignoring case and accents (Escape
  empties it), and a button refreshes the list. It fits a 240 px column.
- Both update by themselves when an agent shows a document, or when one is answered or closed.
- English and French.

## File names

A document's title gives its file name: `name.ext — description` (an em or en dash between spaces)
downloads as `name.ext`. A plain hyphen does not split the title. A title without an extension
downloads as `.html`, the format Timon stores: `rapport — synthèse` gives `rapport.html`. Characters
no file system accepts become `-`; a name is at most 120 characters.

The download gives the page's embedded source when it has one, a
`<script type="text/markdown" id="source">…</script>` block (any `text/*` type except JavaScript),
under the title's name (`.md` when the title names no extension). Otherwise it gives the page,
named `name.html`, or `name.ext.html` when the title names another format but the page carries no
source.

## For your agents: the `conversation-files-naming` skill

Agents only follow the convention if they are told about it. The plugin does not install a skill
itself: that would need `skills:write`, a sensitive permission, just to save a text you can paste
once. To create the skill yourself, save the block below as `SKILL.md`, then run:

```bash
timon skill put conversation-files-naming --file SKILL.md
timon skill attach conversation-files-naming --scope global      # or --scope agent --target <agent>
```

You can also paste it under **Capabilities → Skills** in Timon and attach it from there.

````markdown
---
name: conversation-files-naming
description: How to title and build an HTML document shown with ui_render so the user can find it in the conversation's files and download it under the right name and format.
---

# Naming the documents you show

When you show a document with `ui_render` (or `timon ui-doc render`), the user finds it again under
**Files (N)** in the conversation and in the **Recent files** widget, and can download it. Its
title is its file name.

## The title: `name.ext — description`

- Start with the file name and its extension, then a space, an em dash (—), a space, and a short
  description: `supertest.md — end-to-end test plan`, `orders.csv — November export`.
- A plain hyphen does not separate: `my-report.md - draft` is read as one name.
- Without an extension the download is the page itself, as `.html`: `report — weekly summary`
  gives `report.html`.
- One line, 120 characters at most. Avoid `< > : " / \ | ? *`: they become `-` in the file name.

## A file that is not HTML: embed its source

The page shows a readable preview. Put the raw file in the same page, and the download gives it:

```html
<!doctype html>
<html>
  <body>
    <h1>Supertest</h1>
    <p>The preview the user reads.</p>
    <script type="text/markdown" id="source">
# Supertest

The raw markdown the user downloads.
    </script>
  </body>
</html>
```

- `id="source"` with a `text/*` type: `text/markdown`, `text/csv`, `text/plain`… never
  `text/javascript`.
- The content is raw text: write any `</script` inside it as `<\/script`.
- One source block per page. The download keeps the title's name (`supertest.md`).
- Without the block, a title like `orders.csv — …` downloads as `orders.csv.html`.
- The whole page stays under 512 KiB, source included.
````

## Permissions

| Permission | Why |
| --- | --- |
| `ui-documents:read` | List the documents of a conversation you can see: title, status, origin and dates, never their HTML nor an answer. |
| `missions:read` | Check that a mission is yours before listing its documents, so another account's mission answers `404`; read whether a mission still runs, to tell *expired* from *pending*. The plugin never reads a mission's prompt, summary or conversation. |
| `events:subscribe` | Hear documents being shown, answered or closed (`ui_document_created`, `ui_document_resolved`). |
| `realtime:publish` | Tell your own open tabs that a conversation's files changed (the mission id only), so the count and the widget update by themselves. |

None is sensitive. No storage, no outbound network, no program run on the host, no secret, no
skill written (see above). A document's page only ever loads in a sandboxed frame
(`allow-scripts allow-forms`, never `allow-same-origin`) from Timon's own document address; its HTML
never enters the plugin's page. The download reads that same address with your session and hands
the text to the browser as a file.

## Who sees what

Every route answers for the signed-in account only, with what Timon already shows it: your own
missions. The one exception is Timon's own: for a **superadmin**, Timon does not filter documents by
owner, so the **Recent files** widget lists the documents of every mission that account can see,
other accounts' included. The plugin adds no view of its own on top of Timon's.

## Limits

- **50 documents per mission**: Timon keeps no more, so the conversation list holds them all.
- **512 KiB per document**: Timon's limit for a `ui_render` page, source included.
- **200 documents in the widget** (the newest, across your missions; `GET /recent?limit=` goes up to 500).
- **How long a file is kept**: as long as the mission's chat attachments. Once the mission has been
  over for Timon's retention period, its documents are removed and disappear from the lists; an
  island left open on one says *This document is no longer kept.*
- *Expired* is an estimate: a form left pending on a mission that has ended. A mission that still
  runs but no longer listens shows *pending*.
- A document opened outside its card has no link to Timon: its height does not follow its content
  (the frame fills the island and scrolls), and it cannot send an answer.

## Routes

Mounted by Timon under `/api/plugins/conversation-files/`, for a signed-in account only.

| Method and path | Query | Answer |
| --- | --- | --- |
| `GET /documents` | `?mission=<id>&limit=n` (`limit` 1–50, default 50) | `{ documents: [{ id, title, status, expired, origin: { kind, id }, created_at, updated_at, name, ext }] }`, newest first |
| `GET /documents/:id` | `id`: a document UUID | `{ document: { …the same row…, mission_id, mission_title } }` |
| `GET /recent` | `?limit=n` (1–500, default 200) | `{ documents: [{ …the same row…, mission_id, mission_title }] }`, newest first, across your missions |

`status` is Timon's: `shown`, `pending` (waiting for an answer), `answered`, `dismissed`. `expired` is
true for an agent's `pending` document whose mission no longer runs. `updated_at` is the time it was
answered or closed, else `created_at` (milliseconds). `name` and `ext` come from the title.

A mission or document that is not yours, or no longer exists, answers `404`; no signed-in account,
`401`; a missing or malformed `mission` or `limit`, `400`; documents turned off in Timon, `503`.
Errors are `{ error, code }`, `error` being an English sentence.

## Install

```bash
npm pack                                  # builds timon-plugin-conversation-files-<version>.tgz
timon plugin add ./timon-plugin-conversation-files-<version>.tgz
timon plugin list                         # conversation-files must be `active`
```

Then add **Recent files** from the cockpit's widget list; the **Files** button needs nothing more.
The plugin needs Timon's plugin API 15 or later. An unsigned package only loads where
`developer.unsignedPlugins` is on in the operator's `timon.config.json`.

## Development

Tests run on Node's own test runner, no dependency install:

```bash
node --test "test/*.test.mjs"
```

The browser half is written in `src/` (+ `locales/`) and built into `lib/client.js`, the only file
Timon serves; the pure helpers of `src/logic.js` are also copied to `lib/logic.js` for the host half.
After editing either, run `node scripts/build.mjs`; a test fails when `lib/` is stale.

`scripts/dev-install.sh` installs this folder into the dev instance of the sibling `mission-tags`
plugin (`~/.timon-dev/mission-tags`, daemon on 3210, interface on 3220), and
`sh scripts/dev-install.sh check` runs `timon plugin check` against it. It never starts a daemon:
start it with `sh ../mission-tags/scripts/dev-instance.sh start`.

Licence: MIT.
