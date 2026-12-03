import { useCallback, useEffect, useRef, useState } from 'react'
import { fresh, migrate, type State } from './model'

export const GIST_FILE = 'comeback-os-state.json'
const GIST_API = 'https://api.github.com/gists'
const CONFIG_KEY = 'comeback-os-sync-v1'
const PUSH_DEBOUNCE_MS = 1500

export type SyncConfig = { token: string; gistId: string; lastSyncedAt?: string; enabled: boolean }
export type SyncStatus = 'idle' | 'synced' | 'syncing' | 'offline' | 'error'

export class SyncError extends Error {
  status?: number
  offline?: boolean
  constructor(message: string, opts?: { status?: number; offline?: boolean }) {
    super(message)
    this.name = 'SyncError'
    this.status = opts?.status
    this.offline = opts?.offline
  }
}

export function loadSyncConfig(): SyncConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY)
    if (!raw) return { token: '', gistId: '', enabled: false }
    const parsed = JSON.parse(raw)
    return {
      token: typeof parsed.token === 'string' ? parsed.token : '',
      gistId: typeof parsed.gistId === 'string' ? parsed.gistId : '',
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : undefined,
      enabled: Boolean(parsed.enabled && parsed.token && parsed.gistId),
    }
  } catch {
    return { token: '', gistId: '', enabled: false }
  }
}

export function saveSyncConfig(config: SyncConfig) {
  try {
    if (!config.token && !config.gistId && !config.enabled) localStorage.removeItem(CONFIG_KEY)
    else localStorage.setItem(CONFIG_KEY, JSON.stringify(config))
  } catch { /* ignore storage quota/privacy mode errors */ }
}

export function serializeState(state: State): string {
  // Never allow sync credentials to leak into the serialized Gist payload.
  const { token: _t, gistId: _g, ...safe } = state as State & { token?: unknown; gistId?: unknown }
  const payload: State = { ...safe, version: 2, updatedAt: state.updatedAt ?? new Date().toISOString() }
  return JSON.stringify(payload, null, 2)
}

export function parseRemoteState(raw: string): State | null {
  const trimmed = raw.trim()
  if (!trimmed || trimmed === '{}') return null
  let parsed: unknown
  try { parsed = JSON.parse(trimmed) } catch { throw new SyncError('Remote Gist contains invalid JSON.') }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new SyncError('Remote Gist has an unexpected format.')
  const migrated = migrate(parsed)
  if (!migrated || migrated.version !== 2) throw new SyncError('Remote data was written by an incompatible app version.')
  if (typeof migrated.logs !== 'object' || migrated.logs === null) throw new SyncError('Remote data is missing workout logs.')
  return { ...fresh, ...migrated }
}

const stamp = (s?: State) => {
  const ms = s?.updatedAt ? Date.parse(s.updatedAt) : NaN
  return Number.isFinite(ms) ? ms : 0
}

export function resolveConflict(local: State, remote: State): 'local' | 'remote' | 'equal' {
  const l = stamp(local), r = stamp(remote)
  if (r > l) return 'remote'
  if (l > r) return 'local'
  return 'equal'
}

export function mapSyncError(err: unknown): { status: 'offline' | 'error'; message: string } {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { status: 'offline', message: 'Offline. Changes are saved locally and will sync when back online.' }
  }
  if (err instanceof SyncError) {
    if (err.offline) return { status: 'offline', message: err.message }
    if (err.status === 401) return { status: 'error', message: 'Invalid or expired GitHub token (401). Check your PAT with gist scope.' }
    if (err.status === 404) return { status: 'error', message: 'Gist not found (404). Verify the Gist ID and token access.' }
    if (err.status === 403 || err.status === 429) return { status: 'error', message: 'GitHub API rate limit or permission error. Try again shortly.' }
    return { status: 'error', message: err.message }
  }
  if (err instanceof TypeError) {
    return { status: 'offline', message: 'Network unreachable. Working offline.' }
  }
  return { status: 'error', message: err instanceof Error ? err.message : 'Sync failed.' }
}

function headers(token: string) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
  }
}

async function checkResponse(res: Response) {
  if (res.ok) return res.json()
  let detail = ''
  try { const body = await res.json(); detail = body?.message ? `: ${body.message}` : '' } catch { /* ignore */ }
  throw new SyncError(`GitHub request failed (${res.status})${detail}`, { status: res.status })
}

export async function createPrivateGist(token: string, state: State, fetchImpl: typeof fetch = fetch): Promise<{ gistId: string; state: State }> {
  const stamped: State = { ...state, updatedAt: state.updatedAt ?? new Date().toISOString() }
  const res = await fetchImpl(GIST_API, {
    method: 'POST',
    headers: headers(token),
    body: JSON.stringify({
      description: 'Comeback OS training state (private)',
      public: false,
      files: { [GIST_FILE]: { content: serializeState(stamped) } },
    }),
  })
  const data = await checkResponse(res)
  if (!data?.id) throw new SyncError('GitHub did not return a Gist ID.')
  return { gistId: String(data.id), state: stamped }
}

export async function fetchGistState(token: string, gistId: string, fetchImpl: typeof fetch = fetch): Promise<State | null> {
  const res = await fetchImpl(`${GIST_API}/${encodeURIComponent(gistId.trim())}`, {
    method: 'GET',
    headers: headers(token),
    cache: 'no-store',
  })
  const data = await checkResponse(res)
  const file = data?.files?.[GIST_FILE]
  if (!file) return null
  if (file.truncated && file.raw_url) {
    const rawRes = await fetchImpl(file.raw_url, { headers: { Authorization: `Bearer ${token.trim()}` }, cache: 'no-store' })
    if (!rawRes.ok) throw new SyncError(`Could not read Gist content (${rawRes.status})`, { status: rawRes.status })
    return parseRemoteState(await rawRes.text())
  }
  return parseRemoteState(String(file.content ?? ''))
}

export async function updateGistState(token: string, gistId: string, state: State, fetchImpl: typeof fetch = fetch): Promise<State> {
  const stamped: State = { ...state, updatedAt: state.updatedAt ?? new Date().toISOString() }
  const res = await fetchImpl(`${GIST_API}/${encodeURIComponent(gistId.trim())}`, {
    method: 'PATCH',
    headers: headers(token),
    body: JSON.stringify({
      files: { [GIST_FILE]: { content: serializeState(stamped) } },
    }),
  })
  await checkResponse(res)
  return stamped
}

export function useSync(state: State, localTick: number, replaceFromRemote: (next: State) => void) {
  const [config, setConfig] = useState<SyncConfig>(loadSyncConfig)
  const [status, setStatus] = useState<SyncStatus>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : config.enabled ? 'synced' : 'idle',
  )
  const [error, setError] = useState('')
  const latest = useRef({ state, config, replaceFromRemote })
  latest.current = { state, config, replaceFromRemote }
  const busy = useRef(false)
  const pushTimer = useRef<number | undefined>(undefined)

  const markSynced = useCallback((nextConfig?: SyncConfig) => {
    const now = new Date().toISOString()
    const updated = { ...(nextConfig ?? latest.current.config), lastSyncedAt: now }
    saveSyncConfig(updated)
    setConfig(updated)
    setStatus('synced')
    setError('')
  }, [])

  const fail = useCallback((err: unknown) => {
    const mapped = mapSyncError(err)
    setStatus(mapped.status)
    setError(mapped.message)
  }, [])

  const pullAndMerge = useCallback(async () => {
    const { config: cfg, state: local, replaceFromRemote: apply } = latest.current
    if (!cfg.enabled || !cfg.token || !cfg.gistId || busy.current) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('offline')
      return
    }
    busy.current = true
    setStatus('syncing')
    try {
      const remote = await fetchGistState(cfg.token, cfg.gistId)
      if (!remote) {
        await updateGistState(cfg.token, cfg.gistId, local)
      } else {
        const winner = resolveConflict(local, remote)
        if (winner === 'remote') apply(remote)
        else if (winner === 'local') await updateGistState(cfg.token, cfg.gistId, local)
      }
      markSynced()
    } catch (err) {
      fail(err)
    } finally {
      busy.current = false
    }
  }, [fail, markSynced])

  const pushLocal = useCallback(async () => {
    const { config: cfg, state: local } = latest.current
    if (!cfg.enabled || !cfg.token || !cfg.gistId || busy.current) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setStatus('offline')
      return
    }
    busy.current = true
    setStatus('syncing')
    try {
      await updateGistState(cfg.token, cfg.gistId, local)
      markSynced()
    } catch (err) {
      fail(err)
    } finally {
      busy.current = false
    }
  }, [fail, markSynced])

  // Debounced auto-push after local edits.
  useEffect(() => {
    if (localTick === 0 || !config.enabled) return
    window.clearTimeout(pushTimer.current)
    pushTimer.current = window.setTimeout(() => { void pushLocal() }, PUSH_DEBOUNCE_MS)
    return () => window.clearTimeout(pushTimer.current)
  }, [localTick, config.enabled, pushLocal])

  // Auto-pull on launch, focus, visibilitychange, and online events.
  useEffect(() => {
    if (!config.enabled) return
    void pullAndMerge()
    const onFocus = () => { void pullAndMerge() }
    const onVisible = () => { if (document.visibilityState === 'visible') void pullAndMerge() }
    const onOnline = () => { void pullAndMerge() }
    const onOffline = () => setStatus('offline')
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [config.enabled, config.gistId, pullAndMerge])

  const connect = useCallback(async (rawToken: string, rawGistId: string) => {
    const token = rawToken.trim()
    const gistId = rawGistId.trim()
    if (!token) {
      setError('Paste a GitHub Personal Access Token with the gist scope.')
      setStatus('error')
      return false
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      fail(new SyncError('You are offline. Connect to the internet to link GitHub Gist sync.', { offline: true }))
      return false
    }
    busy.current = true
    setStatus('syncing')
    setError('')
    try {
      if (!gistId) {
        // Device 1 flow: create a new private Gist and upload current local data.
        const created = await createPrivateGist(token, latest.current.state)
        const nextCfg: SyncConfig = { token, gistId: created.gistId, enabled: true, lastSyncedAt: new Date().toISOString() }
        saveSyncConfig(nextCfg)
        setConfig(nextCfg)
        setStatus('synced')
        return true
      }
      // Device 2 flow: link to existing private Gist and pull remote data.
      const remote = await fetchGistState(token, gistId)
      if (remote) latest.current.replaceFromRemote(remote)
      else await updateGistState(token, gistId, latest.current.state)
      const nextCfg: SyncConfig = { token, gistId, enabled: true, lastSyncedAt: new Date().toISOString() }
      saveSyncConfig(nextCfg)
      setConfig(nextCfg)
      setStatus('synced')
      return true
    } catch (err) {
      fail(err)
      return false
    } finally {
      busy.current = false
    }
  }, [fail])

  const disconnect = useCallback(() => {
    window.clearTimeout(pushTimer.current)
    const cleared: SyncConfig = { token: '', gistId: '', enabled: false }
    saveSyncConfig(cleared)
    setConfig(cleared)
    setStatus('idle')
    setError('')
  }, [])

  return { config, status, error, connect, disconnect, syncNow: pullAndMerge }
}
export type SyncHandle = ReturnType<typeof useSync>
