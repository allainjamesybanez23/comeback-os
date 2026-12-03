import { useState } from 'react'
import { AlertTriangle, Check, Cloud, CloudOff, Copy, RefreshCw, Unlink } from 'lucide-react'
import type { SyncHandle, SyncStatus } from '../sync'
import { Dialog } from './ui'

const statusLabel: Record<SyncStatus, string> = {
  idle: 'Not linked',
  synced: 'Synced',
  syncing: 'Syncing…',
  offline: 'Offline',
  error: 'Error',
}

function formatSyncTime(iso?: string) {
  if (!iso) return 'Never'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return 'Never'
  return date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

export function SyncDialog({ sync, close }: { sync: SyncHandle; close(): void }) {
  const [token, setToken] = useState(sync.config.token)
  const [gistId, setGistId] = useState(sync.config.gistId)
  const [copied, setCopied] = useState(false)
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  const busy = sync.status === 'syncing'
  const linked = sync.config.enabled

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    const ok = await sync.connect(token, gistId)
    if (ok && !gistId.trim()) setGistId('')
  }

  async function copyGistId() {
    const id = sync.config.gistId
    if (!id) return
    try {
      await navigator.clipboard.writeText(id)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch { /* fallback: user can select from input */ }
  }

  const dotClass = sync.status === 'error' ? 'status-dot alert' : sync.status === 'offline' || sync.status === 'idle' ? 'status-dot warn' : 'status-dot'

  return <Dialog title="Private Gist Sync" close={close}>
    <div className="sync-status-row">
      <span className="sync-status-main">
        {sync.status === 'offline' ? <CloudOff size={17}/> : <Cloud size={17}/>}
        <strong>{linked ? 'GitHub Gist linked' : 'Local-only mode'}</strong>
      </span>
      <span className={dotClass}>{statusLabel[sync.status]}</span>
    </div>

    <p className="small-note">
      Syncs your workouts, logs, check-ins, and edits between Windows and iPhone using a single <strong>private</strong> GitHub Gist. Your token stays on this device only.
    </p>

    {sync.error && <div className="alert" role="alert"><AlertTriangle size={17}/><p>{sync.error}</p></div>}

    {linked ? <div className="sync-linked">
      <div className="sync-meta">
        <span>Last synced</span>
        <strong className="mono">{formatSyncTime(sync.config.lastSyncedAt)}</strong>
      </div>
      <div className="sync-gist-row">
        <div className="field" style={{ flex: 1 }}>
          <span>Private Gist ID (paste this on your second device)</span>
          <input className="mono" readOnly value={sync.config.gistId} aria-label="Private Gist ID" onFocus={e => e.currentTarget.select()}/>
        </div>
        <button type="button" className="button subtle" onClick={copyGistId} aria-label="Copy Gist ID">
          {copied ? <><Check size={16}/>Copied</> : <><Copy size={16}/>Copy</>}
        </button>
      </div>
      <div className="dialog-actions">
        <button type="button" className="button" disabled={busy} onClick={() => void sync.syncNow()}>
          <RefreshCw size={16} className={busy ? 'spin' : ''} aria-hidden="true"/>{busy ? 'Syncing…' : 'Sync now'}
        </button>
        {confirmDisconnect ? <>
          <button type="button" className="button danger" disabled={busy} onClick={() => { setConfirmDisconnect(false); sync.disconnect(); setToken(''); setGistId('') }}>
            <Unlink size={16} aria-hidden="true"/>Confirm disconnect
          </button>
          <button type="button" className="button ghost" onClick={() => setConfirmDisconnect(false)}>Cancel</button>
        </> : <button type="button" className="button subtle" disabled={busy} onClick={() => setConfirmDisconnect(true)}>
          <Unlink size={16} aria-hidden="true"/>Disconnect
        </button>}
        {!confirmDisconnect && <button type="button" className="button ghost" onClick={close}>Done</button>}
      </div>
    </div> : <form className="form-grid" onSubmit={onSubmit}>
      <label className="field">
        GitHub Personal Access Token (gist scope only)
        <input type="password" value={token} onChange={e => setToken(e.target.value)} placeholder="ghp_… or github_pat_…" autoComplete="off" spellCheck={false} required/>
        <small>Stored locally in this browser/app only. Never uploaded to the Gist.</small>
      </label>
      <label className="field">
        Existing Gist ID (optional)
        <input className="mono" value={gistId} onChange={e => setGistId(e.target.value)} placeholder="Leave blank on Device 1 to create a new private Gist" autoComplete="off" spellCheck={false}/>
        <small>On Device 1: leave blank to upload your data and get an ID. On Device 2: paste the ID from Device 1.</small>
      </label>
      <div className="dialog-actions">
        <button type="submit" className="button" disabled={busy || !token.trim()}>
          <Cloud size={16}/>{busy ? 'Connecting…' : gistId.trim() ? 'Link & pull' : 'Create private Gist'}
        </button>
        <button type="button" className="button ghost" onClick={close}>Cancel</button>
      </div>
    </form>}
  </Dialog>
}
