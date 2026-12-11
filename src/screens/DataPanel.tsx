import { useRef, useState } from 'react'
import './DataPanel.css'
import {
  applyBackup,
  backupToText,
  buildBackup,
  parseBackup,
} from '../storage/backup'
import type { BackupFile } from '../storage/backup'
import { getLevelProgress } from '../engine/progression'
import { useProfileStore } from '../store/profileStore'

type Message = { kind: 'ok' | 'error'; text: string } | null

const MAX_FILE_BYTES = 1000000

function DataPanel() {
  const load = useProfileStore((state) => state.load)
  const fileInput = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<Message>(null)
  const [pending, setPending] = useState<BackupFile | null>(null)

  async function handleExport() {
    try {
      const backup = await buildBackup()
      const blob = new Blob([backupToText(backup)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      const date = new Date().toISOString().slice(0, 10)
      link.href = url
      link.download = `the-system-backup-${date}.json`
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      setMessage({ kind: 'ok', text: 'Backup file created. Keep it somewhere safe.' })
    } catch (error) {
      setMessage({ kind: 'error', text: 'Export failed: ' + String(error) })
    }
  }

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    setPending(null)
    if (!file) {
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      setMessage({ kind: 'error', text: 'File is too large to be a backup.' })
      return
    }
    try {
      const result = parseBackup(await file.text())
      if (result.ok) {
        setPending(result.backup)
        setMessage(null)
      } else {
        setMessage({ kind: 'error', text: result.error })
      }
    } catch (error) {
      setMessage({ kind: 'error', text: 'Could not read the file: ' + String(error) })
    }
  }

  async function handleConfirm() {
    if (!pending) {
      return
    }
    try {
      await applyBackup(pending)
      await load()
      setPending(null)
      setMessage({ kind: 'ok', text: 'Backup restored.' })
    } catch (error) {
      setMessage({ kind: 'error', text: 'Import failed: ' + String(error) })
    }
  }

  function describePending(backup: BackupFile): string {
    const profile = backup.data.profile
    if (!profile) {
      return 'This backup contains no profile. Importing will clear your current data.'
    }
    const hunter = getLevelProgress(profile.hunterXp).level
    const physical = getLevelProgress(profile.physicalXp).level
    const date = new Date(backup.exportedAt).toLocaleString()
    return `${profile.hunterName} | Hunter LV ${hunter} | Physical LV ${physical} | Saved ${date}`
  }

  return (
    <section className="panel data-panel">
      <h2>DATA</h2>
      <p className="data-note">
        Backups are saved as a readable file and are NOT encrypted yet. Keep them private.
      </p>

      <div className="data-buttons">
        <button type="button" className="data-button" onClick={() => void handleExport()}>
          EXPORT BACKUP
        </button>
        <button type="button" className="data-button" onClick={() => fileInput.current?.click()}>
          IMPORT BACKUP
        </button>
      </div>

      <input
        ref={fileInput}
        className="data-file"
        type="file"
        accept=".json,application/json"
        onChange={(event) => void handleFile(event)}
      />

      {pending && (
        <div className="data-confirm">
          <p className="data-summary">{describePending(pending)}</p>
          <p className="data-warning">Importing replaces ALL data on this device.</p>
          <div className="data-buttons">
            <button type="button" className="data-button" onClick={() => void handleConfirm()}>
              REPLACE MY DATA
            </button>
            <button type="button" className="data-button data-button-dim" onClick={() => setPending(null)}>
              CANCEL
            </button>
          </div>
        </div>
      )}

      {message && (
        <p className={message.kind === 'ok' ? 'data-msg data-ok' : 'data-msg data-error'}>
          {message.text}
        </p>
      )}
    </section>
  )
}

export default DataPanel