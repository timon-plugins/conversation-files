// GET /recent (phase C): the documents of the caller's latest missions, for the
// "Recent files" widget. One `ctx.ui.documents.list({ limit })` (D8).
import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, ALICE, BOB } from './helpers.mjs'

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

test('GET /recent answers the rows of /documents plus their mission, newest first', async () => {
  const { call, documents } = setup()
  const res = await call(ALICE, 'get', '/recent')
  assert.equal(res.status, 200)
  assert.deepEqual(documents.calls, [{ limit: 200 }], 'one list, no mission, the default limit')
  assert.deepEqual(res.body.documents.map((d) => d.id), [uuid(5), uuid(6), uuid(2), uuid(3), uuid(1)])
  assert.deepEqual(res.body.documents[0], {
    id: uuid(5),
    title: 'choix.md — which option',
    status: 'pending',
    expired: true,
    origin: { kind: 'agent', id: 'acme.coder' },
    created_at: 6000,
    updated_at: 6000,
    name: 'choix.md',
    ext: 'md',
    mission_id: 'm-a3',
    mission_title: 'Asked and left',
  })
  const byId = Object.fromEntries(res.body.documents.map((d) => [d.id, d]))
  assert.equal(byId[uuid(6)].expired, false, "a plugin's form never expires")
  assert.equal(byId[uuid(3)].expired, false, 'pending on a running mission')
  assert.equal(byId[uuid(1)].mission_title, 'Write the test plan')
  assert.ok(!JSON.stringify(res.body).includes('SECRET HTML'), 'never the HTML')
})

test('GET /recent: an account never sees a document of another', async () => {
  const { call } = setup()
  const alice = await call(ALICE, 'get', '/recent')
  assert.ok(alice.body.documents.every((d) => d.mission_id !== 'm-b1'))
  assert.ok(!JSON.stringify(alice.body).includes('secret-bob'))
  const bob = await call(BOB, 'get', '/recent')
  assert.deepEqual(bob.body.documents.map((d) => d.id), [uuid(4)])
  assert.equal(bob.body.documents[0].mission_title, 'Bob work')
})

test('GET /recent reads a mission only when it holds an agent’s pending document', async () => {
  const { call, missions } = setup()
  const read = []
  const get = missions.get
  missions.get = async (id) => (read.push(id), get(id))
  await call(ALICE, 'get', '/recent')
  assert.deepEqual(read, ['m-a3'], 'm-a1 only has a plugin form pending and needs no status')
})

test('GET /recent: a mission whose status cannot be read leaves its documents unexpired', async () => {
  const { call, missions, errors } = setup()
  missions.get = async () => {
    throw new Error('boom')
  }
  const res = await call(ALICE, 'get', '/recent')
  assert.equal(res.status, 200)
  assert.ok(res.body.documents.every((d) => d.expired === false))
  assert.equal(errors.length, 1, 'logged')
})

test('GET /recent without a signed-in account: 401, and Timon is not asked', async () => {
  const { call, documents } = setup()
  const res = await call(undefined, 'get', '/recent')
  assert.equal(res.status, 401)
  assert.equal(res.body.code, 'unauthenticated')
  assert.equal(documents.calls.length, 0)
})

test('GET /recent?limit: 1–500, clamped, a bad one is 400', async () => {
  const { call, documents } = setup()
  assert.equal((await call(ALICE, 'get', '/recent?limit=2')).body.documents.length, 2)
  await call(ALICE, 'get', '/recent?limit=9999')
  assert.deepEqual(documents.calls.map((c) => c.limit), [2, 500])
  for (const bad of ['0', '-1', 'x', '1.5']) {
    const res = await call(ALICE, 'get', `/recent?limit=${bad}`)
    assert.equal(res.status, 400, bad)
    assert.equal(res.body.code, 'invalid_request', bad)
  }
})

test('GET /recent with documents turned off: 503', async () => {
  const { call, documents } = setup()
  documents.disabled = true
  const res = await call(ALICE, 'get', '/recent')
  assert.equal(res.status, 503)
  assert.equal(res.body.code, 'module_disabled')
})
