// ui_document_created / ui_document_resolved → one invalidation to the owner's tabs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, ALICE } from './helpers.mjs'

const doc = { id: 'd1', missionId: 'm-a1', title: 'a.md — x', status: 'shown' }

test('a new or settled document tells its owner which mission changed, nothing more', async () => {
  const { emit, realtime } = setup()
  await emit(ALICE, 'ui_document_created', { kind: 'ui_document_created', documentId: 'd1', document: doc })
  await emit(ALICE, 'ui_document_resolved', { kind: 'ui_document_resolved', documentId: 'd1', status: 'answered', document: { ...doc, status: 'answered' } })
  assert.deepEqual(realtime.published, [
    { topic: 'documents.changed', payload: { missionId: 'm-a1' }, ownerUserId: ALICE.id },
    { topic: 'documents.changed', payload: { missionId: 'm-a1' }, ownerUserId: ALICE.id },
  ])
})

test('an event outside any account (a job of the plugin) publishes nothing', async () => {
  const { emit, realtime } = setup()
  await emit(undefined, 'ui_document_created', { document: doc })
  assert.deepEqual(realtime.published, [])
})

test('a malformed event publishes nothing and does not throw', async () => {
  const { emit, realtime } = setup()
  await emit(ALICE, 'ui_document_created', {})
  await emit(ALICE, 'ui_document_created', null)
  assert.deepEqual(realtime.published, [])
})

test('a failing publish is logged, not thrown', async () => {
  const { emit, realtime, errors } = setup()
  realtime.publish = () => {
    throw new Error('payload too large')
  }
  await emit(ALICE, 'ui_document_created', { document: doc })
  assert.equal(errors.length, 1)
})
