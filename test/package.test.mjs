// Build up to date, translations complete, manifest as HANDOFF.md describes it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, buildLogic } from '../scripts/build.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (p) => readFileSync(join(root, p), 'utf8')
const json = (p) => JSON.parse(read(p))

function flatten(obj, prefix = '') {
  return Object.entries(obj).flatMap(([k, v]) => (v && typeof v === 'object' ? flatten(v, `${prefix}${k}.`) : [`${prefix}${k}`]))
}

test('lib/client.js and lib/logic.js are the build of src/ and locales/', () => {
  assert.equal(read('lib/client.js'), build(), 'run `node scripts/build.mjs`')
  assert.equal(read('lib/logic.js'), buildLogic(), 'run `node scripts/build.mjs`')
})

test('the built client has no relative import left (Timon serves the file alone)', () => {
  const imports = read('lib/client.js').match(/^import .* from '.*'$/gm) ?? []
  for (const line of imports) assert.match(line, /from '(react|@timon\/[a-z]+)'$/, line)
  assert.ok(!/with \{ type: 'json' \}/.test(read('lib/client.js')))
})

test('every key the client reads exists in en.json; fr.json has no extra key', () => {
  const en = new Set(flatten(json('locales/en.json')))
  for (const key of flatten(json('locales/fr.json'))) assert.ok(en.has(key), `fr-only key ${key}`)
  const used = [...read('src/client.js').matchAll(/\bt\('([\w.]+)'/g)].map((m) => m[1])
  assert.ok(used.length > 0)
  for (const key of used) assert.ok(en.has(key), `missing en key ${key}`)
  // The badge reads `status.${statusKey(row)}`.
  for (const key of ['answered', 'pending', 'expired', 'dismissed']) assert.ok(en.has(`status.${key}`), `missing en key status.${key}`)
})

test('fr.json translates every key of en.json', () => {
  const fr = new Set(flatten(json('locales/fr.json')))
  for (const key of flatten(json('locales/en.json'))) assert.ok(fr.has(key), `missing fr key ${key}`)
})

test('manifest: id, API level, slots and the minimal permissions', () => {
  const pkg = json('package.json')
  assert.equal(pkg.timon.id, 'conversation-files')
  assert.equal(pkg.timon.apiVersion, 15)
  assert.deepEqual(pkg.timon.kind, ['widget', 'island'])
  // `island.content` is admitted exactly: a `.widget` slot does not grant it.
  assert.deepEqual(pkg.timon.client.slots, ['cockpit.widget', 'chat.message.action', 'island.content'])
  assert.deepEqual(pkg.timon.permissions, ['ui-documents:read', 'missions:read', 'events:subscribe', 'realtime:publish'])
  // No storage, no write, nothing sensitive.
  for (const p of pkg.timon.permissions) assert.ok(!/^(storage:|skills:write|http:public|ui-documents:write|missions:transcript)/.test(p), p)
  assert.equal(pkg.timon.migrations, undefined)
  assert.deepEqual(pkg.files, ['lib/', 'README.md', 'LICENSE'])
})

test('every permission is explained in the README', () => {
  const readme = read('README.md')
  for (const p of json('package.json').timon.permissions) assert.ok(readme.includes(`\`${p}\``), p)
})

test('the host half imports nothing outside lib/', () => {
  for (const file of ['lib/index.js', 'lib/routes.js', 'lib/live.js']) {
    for (const [, from] of read(file).matchAll(/from '([^']+)'/g)) assert.match(from, /^\.\/[\w-]+\.js$/, `${file}: ${from}`)
  }
})
