// scripts/dev-install.sh: installs into the mission-tags dev instance, never the main Timon.
// Runs against a fake HOME and a fake `timon` CLI that records its calls: nothing real is touched.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPT = join(root, 'scripts', 'dev-install.sh')
const skip = process.platform === 'win32' && 'POSIX shell script'

let tmp, home, bin, log

before(() => {
  if (skip) return
  tmp = mkdtempSync(join(tmpdir(), 'conversation-files-dev-'))
  home = join(tmp, 'home')
  mkdirSync(join(home, '.timon'), { recursive: true })
  mkdirSync(join(home, '.timon-dev', 'mission-tags'), { recursive: true })
  writeFileSync(join(home, '.timon-dev', 'mission-tags', 'timon.config.json'), '{}\n')
  bin = join(tmp, 'bin')
  log = join(tmp, 'calls')
  mkdirSync(bin)
  writeFileSync(join(bin, 'timon'), `#!/bin/sh\necho "TIMON_HOME=$TIMON_HOME TIMON_API=$TIMON_API $*" >> "${log}"\n`)
  chmodSync(join(bin, 'timon'), 0o755)
})

after(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true })
})

function run(args = [], env = {}) {
  if (existsSync(log)) rmSync(log)
  const r = spawnSync('sh', [SCRIPT, ...args], { encoding: 'utf8', env: { HOME: home, PATH: `${bin}:/usr/bin:/bin`, ...env } })
  return { status: r.status, out: r.stdout, err: r.stderr, calls: existsSync(log) ? readFileSync(log, 'utf8') : '' }
}

test('installs this folder into the mission-tags dev instance, daemon 3210', { skip }, () => {
  const r = run()
  assert.equal(r.status, 0, r.err)
  assert.equal(r.calls, `TIMON_HOME=${join(home, '.timon-dev', 'mission-tags')} TIMON_API=http://127.0.0.1:3210 plugin add ${root} --yes\n`)
})

test('check runs `timon plugin check` against the same instance', { skip }, () => {
  const r = run(['check'])
  assert.equal(r.status, 0, r.err)
  assert.match(r.calls, /TIMON_API=http:\/\/127\.0\.0\.1:3210 plugin check /)
})

test('refuses the main home, what lies under it, a link to it and `..`', { skip }, () => {
  const link = join(tmp, 'link-to-main')
  symlinkSync(join(home, '.timon'), link)
  for (const dir of [join(home, '.timon'), join(home, '.timon', 'sub'), link, `${home}/.timon-dev/../elsewhere`]) {
    const r = run([], { CONVERSATION_FILES_DEV_HOME: dir })
    assert.equal(r.status, 64, dir)
    assert.match(r.err, /refused/, dir)
    assert.equal(r.calls, '', `${dir}: timon never called`)
  }
})

test('refuses the main instance ports', { skip }, () => {
  for (const port of ['3010', '3110']) {
    const r = run([], { CONVERSATION_FILES_DEV_PORT: port })
    assert.equal(r.status, 64, port)
    assert.equal(r.calls, '')
  }
})

test('without a dev instance it says how to make one and calls nothing', { skip }, () => {
  const r = run([], { CONVERSATION_FILES_DEV_HOME: join(tmp, 'nowhere') })
  assert.equal(r.status, 64)
  assert.match(r.err, /dev-instance\.sh init/)
  assert.equal(r.calls, '')
})

test('never starts a daemon', () => {
  const text = readFileSync(SCRIPT, 'utf8')
  assert.ok(!/dist\/index\.js|\bexec\b|timon (start|serve|daemon)/.test(text.replace(/^#.*$/gm, '')))
})
