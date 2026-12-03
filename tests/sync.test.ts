import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { days } from '../src/data/comebackProgram'
import { fresh, type State } from '../src/model'
import {
  GIST_FILE,
  SyncError,
  createPrivateGist,
  fetchGistState,
  mapSyncError,
  parseRemoteState,
  resolveConflict,
  serializeState,
  updateGistState,
} from '../src/sync'

test('serializeState writes version 2, ensures updatedAt, and never includes credentials', () => {
  const dirty = { ...fresh, token: 'ghp_secret', gistId: 'abc123' } as State & { token: string; gistId: string }
  const json = serializeState(dirty)
  const parsed = JSON.parse(json)
  assert.equal(parsed.version, 2)
  assert.equal(typeof parsed.updatedAt, 'string')
  assert.ok(!('token' in parsed))
  assert.ok(!('gistId' in parsed))
})

test('parseRemoteState migrates v1 data, accepts v2, handles empty gist, and rejects invalid versions', () => {
  assert.equal(parseRemoteState(''), null)
  assert.equal(parseRemoteState('{}'), null)

  const v1 = { ...fresh, version: 1, edits: { '3/1/0': [{ ...days[1].main[0], minPhase: 2 }] } }
  const migrated = parseRemoteState(JSON.stringify(v1))
  assert.ok(migrated)
  assert.equal(migrated.version, 2)
  assert.equal(migrated.edits['3/1/0'][0].gate, 'phase2')

  const v2 = parseRemoteState(JSON.stringify({ ...fresh, updatedAt: '2026-12-03T10:00:00.000Z' }))
  assert.equal(v2?.updatedAt, '2026-12-03T10:00:00.000Z')

  assert.throws(() => parseRemoteState('{not-json'), /invalid JSON/i)
  assert.throws(() => parseRemoteState(JSON.stringify({ version: 99, logs: {} })), /incompatible app version/i)
  assert.throws(() => parseRemoteState(JSON.stringify({ version: 2 })), /missing workout logs/i)
})

test('resolveConflict picks newest updatedAt timestamp', () => {
  const older: State = { ...fresh, updatedAt: '2026-12-03T08:00:00.000Z' }
  const newer: State = { ...fresh, updatedAt: '2026-12-03T09:30:00.000Z' }
  assert.equal(resolveConflict(older, newer), 'remote')
  assert.equal(resolveConflict(newer, older), 'local')
  assert.equal(resolveConflict(newer, { ...newer }), 'equal')
  assert.equal(resolveConflict({ ...fresh }, newer), 'remote')
  assert.equal(resolveConflict(newer, { ...fresh }), 'local')
})

test('mapSyncError maps 401, 404, 403/429, and network errors cleanly', () => {
  assert.match(mapSyncError(new SyncError('unauth', { status: 401 })).message, /401/)
  assert.match(mapSyncError(new SyncError('missing', { status: 404 })).message, /404/)
  assert.match(mapSyncError(new SyncError('limited', { status: 429 })).message, /rate limit/i)
  assert.match(mapSyncError(new SyncError('forbidden', { status: 403 })).message, /rate limit|permission/i)
  assert.equal(mapSyncError(new TypeError('Failed to fetch')).status, 'offline')
})

test('Gist API helpers create private gist, pull (including truncated raw_url), and push updates', async () => {
  let lastInit: RequestInit | undefined
  let lastUrl = ''
  const mockFetch = (async (url: string | URL, init?: RequestInit) => {
    lastUrl = String(url)
    lastInit = init
    if (init?.method === 'POST') {
      return new Response(JSON.stringify({ id: 'gist-999' }), { status: 201 })
    }
    if (init?.method === 'PATCH') {
      return new Response(JSON.stringify({ id: 'gist-999' }), { status: 200 })
    }
    if (lastUrl.includes('gist.githubusercontent.com')) {
      return new Response(JSON.stringify({ ...fresh, updatedAt: '2026-12-03T12:00:00.000Z' }), { status: 200 })
    }
    return new Response(JSON.stringify({
      files: { [GIST_FILE]: { truncated: true, raw_url: 'https://gist.githubusercontent.com/u/raw/comeback-os-state.json' } },
    }), { status: 200 })
  }) as unknown as typeof fetch

  const created = await createPrivateGist('tok_123', fresh, mockFetch)
  assert.equal(created.gistId, 'gist-999')
  const postBody = JSON.parse(String(lastInit?.body))
  assert.equal(postBody.public, false)
  assert.ok(GIST_FILE in postBody.files)

  const pulled = await fetchGistState('tok_123', 'gist-999', mockFetch)
  assert.equal(pulled?.updatedAt, '2026-12-03T12:00:00.000Z')

  const pushed = await updateGistState('tok_123', 'gist-999', { ...fresh, updatedAt: '2026-12-03T13:00:00.000Z' }, mockFetch)
  assert.equal(pushed.updatedAt, '2026-12-03T13:00:00.000Z')
  assert.equal(lastInit?.method, 'PATCH')
})
