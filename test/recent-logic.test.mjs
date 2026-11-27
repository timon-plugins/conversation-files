// Pure helpers of the "Recent files" widget (phase C): search, grouping, link.
import test from 'node:test'
import assert from 'node:assert/strict'
import { foldText, filterDocuments, groupByMission, conversationPath } from '../src/logic.js'

const row = (id, created_at, mission_id, extra = {}) => ({ id, created_at, mission_id, mission_title: `T ${mission_id}`, name: `${id}.md`, title: `${id}.md — x`, ...extra })

test('foldText drops case, accents and extra blanks', () => {
  assert.equal(foldText('  Résumé   ÉTÉ '), 'resume ete')
  assert.equal(foldText('Ça Œuvre'), 'ca œuvre')
  assert.equal(foldText(null), '')
  assert.equal(foldText(42), '42')
})

test('filterDocuments matches the file name or the title, ignoring case and accents', () => {
  const rows = [
    row('a', 3, 'm1', { name: 'supertest.md', title: 'supertest.md — plan de test' }),
    row('b', 2, 'm1', { name: 'rapport.html', title: 'rapport — synthèse de la semaine' }),
    row('c', 1, 'm2', { name: 'données.csv', title: 'données.csv — export' }),
  ]
  assert.deepEqual(filterDocuments(rows, '').map((r) => r.id), ['a', 'b', 'c'], 'empty query keeps all')
  assert.deepEqual(filterDocuments(rows, '   ').map((r) => r.id), ['a', 'b', 'c'])
  assert.deepEqual(filterDocuments(rows, 'SUPER').map((r) => r.id), ['a'])
  assert.deepEqual(filterDocuments(rows, 'synthese').map((r) => r.id), ['b'], 'title, accent-free query')
  assert.deepEqual(filterDocuments(rows, 'DONNEES').map((r) => r.id), ['c'], 'name with accents')
  assert.deepEqual(filterDocuments(rows, 'zzz'), [])
  assert.deepEqual(filterDocuments(null, 'a'), [])
  assert.notEqual(filterDocuments(rows, ''), rows, 'a new array')
})

test('groupByMission: the mission with the newest document first, each newest first', () => {
  const groups = groupByMission([
    row('old-1', 1, 'm1'),
    row('new-2', 9, 'm2'),
    row('mid-1', 5, 'm1'),
    row('old-2', 2, 'm2'),
    row('lone', 7, 'm3', { mission_title: null }),
    { id: 'orphan', created_at: 10 },
    null,
  ])
  assert.deepEqual(groups.map((g) => g.missionId), ['m2', 'm3', 'm1'])
  assert.deepEqual(groups.map((g) => g.documents.map((d) => d.id)), [['new-2', 'old-2'], ['lone'], ['mid-1', 'old-1']])
  assert.deepEqual(groups.map((g) => g.latest), [9, 7, 5])
  assert.equal(groups[0].missionTitle, 'T m2')
  assert.equal(groups[1].missionTitle, null, 'no title: the widget names it')
  assert.deepEqual(groupByMission(undefined), [])
})

test('conversationPath points at the mission’s chat, encoded', () => {
  assert.equal(conversationPath('m-1'), '/chat?mission=m-1')
  assert.equal(conversationPath('a b&c'), '/chat?mission=a%20b%26c')
})
