// GET /documents?mission=<id>: shape, isolation between accounts, 404, 401, 400.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, ALICE, BOB } from './helpers.mjs'

test('lists the documents of a mission, newest first, in the documented shape', async () => {
  const { call } = setup()
  const res = await call(ALICE, 'get', '/documents?mission=m-a1')
  assert.equal(res.status, 200)
  assert.deepEqual(Object.keys(res.body), ['documents'])
  const docs = res.body.documents
  assert.deepEqual(docs.map((d) => d.name), ['rapport.html', 'Pick a slot.html', 'supertest.md'])
  for (const d of docs) {
    assert.deepEqual(Object.keys(d).sort(), ['created_at', 'expired', 'ext', 'id', 'name', 'origin', 'status', 'title', 'updated_at'])
  }
  const [rapport, slot, supertest] = docs
  assert.deepEqual(supertest, {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'supertest.md — the plan of the end-to-end tests',
    status: 'shown',
    expired: false,
    origin: { kind: 'agent', id: 'acme.coder' },
    created_at: 1000,
    updated_at: 1000,
    name: 'supertest.md',
    ext: 'md',
  })
  // Answered: updated_at is the resolution time.
  assert.equal(rapport.status, 'answered')
  assert.equal(rapport.updated_at, 5000)
  assert.equal(rapport.ext, 'html')
  assert.deepEqual(slot.origin, { kind: 'plugin', id: 'acme-forms' })
  assert.equal(slot.status, 'pending')
})

test('never sends the HTML, the reply or the mission of another document', async () => {
  const { call } = setup()
  const res = await call(ALICE, 'get', '/documents?mission=m-a1')
  const text = JSON.stringify(res.body)
  assert.ok(!text.includes('SECRET HTML'))
  assert.ok(!text.includes('secret-bob'))
})

test('a mission with no document answers an empty list', async () => {
  const { call } = setup()
  const res = await call(ALICE, 'get', '/documents?mission=m-a2')
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { documents: [] })
})

test("another account's mission answers 404, never its documents", async () => {
  const { call } = setup()
  const res = await call(ALICE, 'get', '/documents?mission=m-b1')
  assert.equal(res.status, 404)
  assert.equal(res.body.code, 'not_found')
  assert.ok(!JSON.stringify(res.body).includes('secret-bob'))
  // And the other way round: Bob sees his own, never Alice's.
  const bob = await call(BOB, 'get', '/documents?mission=m-b1')
  assert.deepEqual(bob.body.documents.map((d) => d.name), ['secret-bob.md'])
  assert.equal((await call(BOB, 'get', '/documents?mission=m-a1')).status, 404)
})

test('an unknown mission answers 404', async () => {
  const { call } = setup()
  assert.equal((await call(ALICE, 'get', '/documents?mission=m-gone')).status, 404)
})

test('without a signed-in account: 401, and Timon is not asked', async () => {
  const { call, documents } = setup()
  const res = await call(undefined, 'get', '/documents?mission=m-a1')
  assert.equal(res.status, 401)
  assert.equal(res.body.code, 'unauthenticated')
  assert.equal(documents.calls.length, 0)
})

test('a missing or malformed mission id, or a bad limit, answers 400', async () => {
  const { call } = setup()
  for (const url of ['/documents', '/documents?mission=', '/documents?mission=../x', '/documents?mission=m-a1&limit=0', '/documents?mission=m-a1&limit=two']) {
    const res = await call(ALICE, 'get', url)
    assert.equal(res.status, 400, url)
    assert.equal(res.body.code, 'invalid_request', url)
    assert.equal(typeof res.body.error, 'string', url)
  }
})

test('limit is passed to Timon, capped at 50, and bounds the answer', async () => {
  const { call, documents } = setup()
  const res = await call(ALICE, 'get', '/documents?mission=m-a1&limit=2')
  assert.equal(res.body.documents.length, 2)
  assert.deepEqual(documents.calls.at(-1), { missionId: 'm-a1', limit: 2 })
  await call(ALICE, 'get', '/documents?mission=m-a1&limit=900')
  assert.deepEqual(documents.calls.at(-1), { missionId: 'm-a1', limit: 50 })
  await call(ALICE, 'get', '/documents?mission=m-a1')
  assert.deepEqual(documents.calls.at(-1), { missionId: 'm-a1', limit: 50 })
})

test('documents turned off in Timon answer 503 module_disabled', async () => {
  const { call, documents } = setup()
  documents.disabled = true
  const res = await call(ALICE, 'get', '/documents?mission=m-a1')
  assert.equal(res.status, 503)
  assert.equal(res.body.code, 'module_disabled')
})

test('an unexpected failure answers 500 and is logged, without details', async () => {
  const { call, documents, errors } = setup()
  documents.list = async () => {
    throw new Error('database is locked at /secret/path')
  }
  const res = await call(ALICE, 'get', '/documents?mission=m-a1')
  assert.equal(res.status, 500)
  assert.ok(!JSON.stringify(res.body).includes('/secret/path'))
  assert.equal(errors.length, 1)
})
