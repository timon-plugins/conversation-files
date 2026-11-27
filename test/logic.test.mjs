// Pure helpers: title convention, safe file names, sort, embedded source, Timon's bootstrap.
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseTitle, safeBase, safeFileName, sortDocuments, extractSource, stripBootstrap, downloadOf, documentRow, NAME_MAX } from '../src/logic.js'

test('`name.ext — description`: the file name, its extension and the description', () => {
  assert.deepEqual(parseTitle('supertest.md — the plan of the end-to-end tests'), {
    base: 'supertest', ext: 'md', name: 'supertest.md', description: 'the plan of the end-to-end tests', explicit: true,
  })
  assert.equal(parseTitle('Data.CSV – export').ext, 'csv')
  assert.equal(parseTitle('notes.md').name, 'notes.md')
  assert.equal(parseTitle('mon rapport.md — v2').name, 'mon rapport.md')
})

test('no extension in the head: `.html`, the stored format', () => {
  assert.deepEqual(parseTitle('rapport — synthèse de la semaine'), {
    base: 'rapport', ext: 'html', name: 'rapport.html', description: 'synthèse de la semaine', explicit: false,
  })
  assert.equal(parseTitle('Pick a slot').name, 'Pick a slot.html')
  // A version number is no extension, a hyphen is no separator.
  assert.equal(parseTitle('Plan v1.2').name, 'Plan v1.2.html')
  assert.equal(parseTitle('Version 2.0 du plan').name, 'Version 2.0 du plan.html')
  assert.equal(parseTitle('to-do - list.md').name, 'to-do - list.md')
})

test('empty or odd titles still give a file name', () => {
  for (const title of ['', '   ', null, undefined, 42, ' — only a description', '.md']) {
    const p = parseTitle(title)
    assert.match(p.name, /^document\.(html|md)$/, String(title))
  }
})

test('forbidden characters never reach a file name', () => {
  assert.equal(safeFileName('a/b\\c:d*e?f"g<h>i|j.md — x'), 'a-b-c-d-e-f-g-h-i-j.md')
  assert.equal(safeFileName('../../etc/passwd'), 'etc-passwd.html')
  assert.equal(safeFileName('line\u0000\u001fbreak.txt'), 'line--break.txt')
  assert.equal(safeFileName('.hidden.md'), 'hidden.md')
  assert.equal(safeFileName('trailing dot. .md'), 'trailing dot.md')
  assert.equal(safeFileName('CON.txt'), '_CON.txt')
  assert.equal(safeFileName('nul — device'), '_nul.html')
  const long = safeFileName(`${'x'.repeat(300)}.md`)
  assert.ok(long.length <= NAME_MAX && long.endsWith('.md'), long)
  assert.equal(safeBase('   '), 'document')
})

test('sortDocuments: newest first, stable on equal times, input untouched', () => {
  const input = [{ id: 'b', created_at: 1 }, { id: 'c', created_at: 3 }, { id: 'a', created_at: 1 }]
  assert.deepEqual(sortDocuments(input).map((d) => d.id), ['c', 'a', 'b'])
  assert.deepEqual(input.map((d) => d.id), ['b', 'c', 'a'])
})

const MD = '# Plan\n\n- step one\n- `</script>` escaped below\n'

test('extractSource: the markdown an agent embedded, attributes in any order', () => {
  const page = `<!doctype html><html><body><article>preview</article>
  <script type="text/markdown" id="source">
# Plan

- step one
- \`<\\/script>\` escaped below
  </script></body></html>`
  assert.deepEqual(extractSource(page), { type: 'text/markdown', text: MD.trimEnd() })
  const swapped = "<script id='source' type='text/markdown'>a</script>"
  assert.deepEqual(extractSource(swapped), { type: 'text/markdown', text: 'a' })
  assert.deepEqual(extractSource('<script id=source type=text/csv>a,b</script>'), { type: 'text/csv', text: 'a,b' })
})

test('extractSource: absent, executable or another id gives null', () => {
  assert.equal(extractSource('<!doctype html><p>no source</p>'), null)
  assert.equal(extractSource('<script id="source">alert(1)</script>'), null)
  assert.equal(extractSource('<script type="text/javascript" id="source">x</script>'), null)
  assert.equal(extractSource('<script type="text/markdown" id="preview">x</script>'), null)
  assert.equal(extractSource(null), null)
})

// The exact shape Timon injects (orchestrator `injectBootstrap`), shortened inside.
const BOOT = "<script>(function () {\n  'use strict';\n  var host = window.parent;\n  request('ui/initialize', { appInfo: { name: 'timon-document', version: '1' } });\n})();</script>"

test('stripBootstrap removes what Timon injected after the doctype, or first', () => {
  const page = '<!doctype html><html><body>hi</body></html>'
  assert.deepEqual(stripBootstrap(`<!doctype html>${BOOT}<html><body>hi</body></html>`), { html: page, stripped: true })
  assert.deepEqual(stripBootstrap(`﻿  <!DOCTYPE html>${BOOT}<p>x</p>`), { html: '﻿  <!DOCTYPE html><p>x</p>', stripped: true })
  assert.deepEqual(stripBootstrap(`${BOOT}<p>no doctype</p>`), { html: '<p>no doctype</p>', stripped: true })
})

test("stripBootstrap leaves an author's own first script, or a raw page, alone", () => {
  for (const page of [
    '<!doctype html><script>(function () { mine() })();</script><p>x</p>',
    '<!doctype html><p>x</p>' + BOOT,
    '<p>raw</p>',
  ]) {
    assert.deepEqual(stripBootstrap(page), { html: page, stripped: false })
  }
})

test('downloadOf: the embedded source under the title name', () => {
  const page = `<!doctype html>${BOOT}<article>preview</article><script type="text/markdown" id="source">\n# Hi\n</script>`
  assert.deepEqual(downloadOf('supertest.md — the plan', page), { fileName: 'supertest.md', type: 'text/markdown;charset=utf-8', text: '# Hi', from: 'source' })
  // No extension in the title, markdown inside: `.md`.
  assert.equal(downloadOf('rapport — semaine', page).fileName, 'rapport.md')
})

test('downloadOf: without a source, the page without the bootstrap, as .html', () => {
  const page = `<!doctype html>${BOOT}<p>x</p>`
  assert.deepEqual(downloadOf('rapport — semaine', page), { fileName: 'rapport.html', type: 'text/html;charset=utf-8', text: '<!doctype html><p>x</p>', from: 'html-stripped' })
  // A title naming another format, with no source to give it: the HTML, said so by its name.
  assert.equal(downloadOf('data.csv — table', '<table></table>').fileName, 'data.csv.html')
  assert.equal(downloadOf('data.csv — table', '<table></table>').from, 'html')
})

test('documentRow maps a Timon document view onto the route row', () => {
  const row = documentRow({ id: 'd', missionId: 'm', title: 'a.md — b', status: 'dismissed', origin: { kind: 'agent', id: 'acme.coder' }, createdAt: 10, resolvedAt: 20, html: 'never' })
  assert.deepEqual(row, { id: 'd', title: 'a.md — b', status: 'dismissed', origin: { kind: 'agent', id: 'acme.coder' }, created_at: 10, updated_at: 20, name: 'a.md', ext: 'md' })
  assert.deepEqual(documentRow({ id: 1, title: 'x' }).origin, { kind: '', id: null })
})
