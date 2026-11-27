// GET /documents/:id (phase B: the island reads one document) and the `expired`
// flag both routes carry (D7, D14).
import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, ALICE, BOB } from './helpers.mjs'

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

test('GET /documents/:id answers the row of /documents plus its mission', async () => {
  const { call } = setup()
  const res = await call(ALICE, 'get', `/documents/${uuid(1)}`)
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, {
    document: {
      id: uuid(1),
      title: 'supertest.md — the plan of the end-to-end tests',
      status: 'shown',
      expired: false,
      origin: { kind: 'agent', id: 'acme.coder' },
      created_at: 1000,
      updated_at: 1000,
      name: 'supertest.md',
      ext: 'md',
      mission_id: 'm-a1',
      mission_title: 'Write the test plan',
    },
  })
  assert.ok(!JSON.stringify(res.body).includes('SECRET HTML'), 'never the HTML')
})

test('an upper-case id is read like Timon reads it', async () => {
  const { call } = setup()
  const res = await call(ALICE, 'get', `/documents/${uuid(2).toUpperCase()}`)
  assert.equal(res.status, 200)
  assert.equal(res.body.document.name, 'rapport.html')
})

test("another account's document answers 404, never its title", async () => {
  const { call } = setup()
  const res = await call(ALICE, 'get', `/documents/${uuid(4)}`)
  assert.equal(res.status, 404)
  assert.equal(res.body.code, 'not_found')
  assert.ok(!JSON.stringify(res.body).includes('secret-bob'))
  assert.equal((await call(BOB, 'get', `/documents/${uuid(4)}`)).status, 200)
  assert.equal((await call(BOB, 'get', `/documents/${uuid(1)}`)).status, 404)
})

test('an unknown or malformed id answers 404, and a malformed one never reaches Timon', async () => {
  const { call, documents } = setup()
  assert.equal((await call(ALICE, 'get', `/documents/${uuid(99)}`)).status, 404)
  const before = documents.calls.length
  for (const id of ['x', '..', 'm-a1', `${uuid(1)}x`]) {
    const res = await call(ALICE, 'get', `/documents/${encodeURIComponent(id)}`)
    assert.equal(res.status, 404, id)
    assert.equal(res.body.code, 'not_found', id)
  }
  assert.equal(documents.calls.length, before)
})

test('GET /documents/:id without a signed-in account: 401, and Timon is not asked', async () => {
  const { call, documents } = setup()
  const res = await call(undefined, 'get', `/documents/${uuid(1)}`)
  assert.equal(res.status, 401)
  assert.equal(res.body.code, 'unauthenticated')
  assert.equal(documents.calls.length, 0)
})

test('GET /documents/:id with documents turned off: 503', async () => {
  const { call, documents } = setup()
  documents.disabled = true
  const res = await call(ALICE, 'get', `/documents/${uuid(1)}`)
  assert.equal(res.status, 503)
  assert.equal(res.body.code, 'module_disabled')
})

test("expired: an agent's pending document on a mission that no longer runs", async () => {
  const { call } = setup()
  const list = await call(ALICE, 'get', '/documents?mission=m-a3')
  const byName = Object.fromEntries(list.body.documents.map((d) => [d.name, d]))
  assert.equal(byName['choix.md'].status, 'pending')
  assert.equal(byName['choix.md'].expired, true, 'the agent can no longer get the answer')
  assert.equal(byName['Plugin form.html'].expired, false, "a plugin's form still gets its answer")
  const one = await call(ALICE, 'get', `/documents/${uuid(5)}`)
  assert.equal(one.body.document.expired, true)
  // On a running mission, a pending document is only pending.
  const running = await call(ALICE, 'get', '/documents?mission=m-a1')
  for (const d of running.body.documents) assert.equal(d.expired, false, d.name)
})

test('expired follows the real mission statuses, and never a status it does not know', async () => {
  for (const [status, expected] of [['running', false], ['completed', true], ['failed', true], ['terminated', true], [undefined, false], ['', false]]) {
    const missions = [{ id: 'm-x', owner: ALICE.id, title: 'x', status }]
    const documents = [{ id: uuid(7), missionId: 'm-x', missionTitle: 'x', title: 'q.md — ?', origin: { kind: 'agent', id: 'acme.coder' }, status: 'pending', bridge: 'timon', createdAt: 1, resolvedAt: null, owner: ALICE.id }]
    const { call } = setup({ missions, documents })
    const res = await call(ALICE, 'get', '/documents?mission=m-x')
    assert.equal(res.body.documents[0].expired, expected, String(status))
  }
})
