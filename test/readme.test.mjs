// The README is shipped and carries the naming skill people paste into Timon
// (HANDOFF D9, D21): it must hold a usable SKILL.md and say what the plugin asks for.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseTitle, downloadOf } from '../src/logic.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const readme = readFileSync(join(root, 'README.md'), 'utf8')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

function skillBlock() {
  const m = /````markdown\n([\s\S]*?)\n````/.exec(readme)
  assert.ok(m, 'the README holds the skill in a ````markdown block')
  return m[1]
}

test('the README skill is a SKILL.md named conversation-files-naming, with a description', () => {
  const skill = skillBlock()
  const front = /^---\n([\s\S]*?)\n---\n/.exec(skill)
  assert.ok(front, 'front matter first')
  assert.match(front[1], /^name: conversation-files-naming$/m)
  assert.match(front[1], /^description: .{40,}$/m)
  assert.ok(readme.includes('timon skill put conversation-files-naming --file SKILL.md'))
})

test('the skill teaches what the plugin reads: title convention, source block, escape', () => {
  const skill = skillBlock()
  assert.ok(skill.includes('`name.ext — description`'))
  assert.ok(skill.includes('<script type="text/markdown" id="source">'))
  assert.ok(skill.includes('<\\/script'), 'the escape of </script')
  // Its examples read as it says.
  assert.equal(parseTitle('supertest.md — end-to-end test plan').name, 'supertest.md')
  assert.equal(parseTitle('report — weekly summary').name, 'report.html')
  assert.equal(parseTitle('my-report.md - draft').name, 'my-report.md - draft.html', 'a hyphen does not split')
  const html = /```html\n([\s\S]*?)\n```/.exec(skill)[1]
  const file = downloadOf('supertest.md — end-to-end test plan', html)
  assert.equal(file.fileName, 'supertest.md')
  assert.equal(file.text, '# Supertest\n\nThe raw markdown the user downloads.')
  assert.equal(downloadOf('orders.csv — November export', '<p>no source</p>').fileName, 'orders.csv.html')
})

test('the README explains every permission, the superadmin view and the limits', () => {
  for (const p of pkg.timon.permissions) assert.ok(readme.includes(`| \`${p}\` |`), `permission ${p} explained`)
  assert.ok(!pkg.timon.permissions.includes('skills:write'), 'no sensitive permission for the skill')
  for (const words of ['superadmin', '50 documents per mission', '512 KiB', 'retention', 'GET /recent', 'allow-scripts allow-forms']) {
    assert.ok(readme.includes(words), words)
  }
})
