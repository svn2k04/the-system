import { useRef, useState } from 'react'
import './DataPanel.css'
import Collapsible from '../components/Collapsible'
import {
  MAX_BACKUP_SIZE,
  applyBackup,
  backupToText,
  buildBackup,
  parseBackup,
  readCurrentExtras,
} from '../storage/backup'
import type { BackupFile } from '../storage/backup'
import type { HealthState } from '../storage/db'
import { getLevelProgress } from '../engine/progression'
import { useBodyStore } from '../store/bodyStore'
import { useHealthStore } from '../store/healthStore'
import { useLogStore } from '../store/logStore'
import { usePlanStore } from '../store/planStore'
import { useProfileStore } from '../store/profileStore'

type Message = { kind: 'ok' | 'error'; text: string } | null

// What the device holds now. 'unknown' means it could not be read.
type CurrentExtras =
  | { hasBody: boolean; planExercises: number; setCount: number; awardCount: number }
  | 'unknown'

// ['a', 'b', 'c'] -> 'a, b and c'
function joinWords(words: string[]): string {
  if (words.length <= 1) {
    return words.join('')
  }
  return words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1]
}

function countExercises(backup: BackupFile): number {
  return (backup.data.plans ?? []).reduce((total, plan) => total + plan.exerciseIds.length, 0)
}

function DataPanel() {
  const load = useProfileStore((state) => state.load)
  const loadHealth = useHealthStore((state) => state.load)
  const loadBody = useBodyStore((state) => state.load)
  const loadPlans = usePlanStore((state) => state.load)
  const currentHealth = useHealthStore((state) => state.state)
  const fileInput = useRef<HTMLInputElement>(null)
  const [message, setMessage] = useState<Message>(null)
  const [pending, setPending] = useState<BackupFile | null>(null)
  // Notices about a VALID file (they never block the import).
  const [notices, setNotices] = useState<string[]>([])
  const [current, setCurrent] = useState<CurrentExtras>('unknown')
  const [working, setWorking] = useState(false)

  async function handleExport() {
    setWorking(true)
    setMessage(null)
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
    } finally {
      setWorking(false)
    }
  }

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    setPending(null)
    if (!file) {
      return
    }
    if (file.size > MAX_BACKUP_SIZE) {
      setMessage({ kind: 'error', text: 'File is too large to be a backup.' })
      return
    }
    setWorking(true)
    setMessage(null)
    try {
      const result = parseBackup(await file.text())
      if (result.ok) {
        try {
          setCurrent(await readCurrentExtras())
        } catch {
          setCurrent('unknown')
        }
        setPending(result.backup)
        setNotices(result.warnings)
        setMessage(null)
      } else {
        setMessage({ kind: 'error', text: result.error })
      }
    } catch (error) {
      setMessage({ kind: 'error', text: 'Could not read the file: ' + String(error) })
    } finally {
      setWorking(false)
    }
  }

  async function handleConfirm() {
    if (!pending || working) {
      return
    }
    setWorking(true)
    setMessage(null)
    try {
      await applyBackup(pending)
      // Reload every store that reads the database.
      await load()
      await loadHealth()
      await loadBody()
      await loadPlans()
      // The log store keeps only small open lists: reload the ones that are open.
      const log = useLogStore.getState()
      if (log.today !== null) {
        await log.loadToday()
      }
      if (log.history !== null) {
        await log.loadForExercise(log.history.exerciseId)
      }
      setPending(null)
      setMessage({ kind: 'ok', text: 'Backup restored.' })
    } catch (error) {
      setMessage({ kind: 'error', text: 'Import failed: ' + String(error) })
    } finally {
      setWorking(false)
    }
  }

  // The health state the user will have after this import.
  function resultingHealth(backup: BackupFile): HealthState {
    const health = backup.data.health
    if (health === undefined) {
      return currentHealth
    }
    if (health === null) {
      return 'normal'
    }
    return health.state
  }

  function describeProfile(backup: BackupFile): string {
    const profile = backup.data.profile
    if (!profile) {
      return 'This backup contains no profile. Importing will clear your current data.'
    }
    const hunter = getLevelProgress(profile.hunterXp).level
    const physical = getLevelProgress(profile.physicalXp).level
    const date = new Date(backup.exportedAt).toLocaleString()
    return `${profile.hunterName} | Hunter LV ${hunter} | Physical LV ${physical} | Saved ${date}`
  }

  function describeHealth(backup: BackupFile): string {
    if (backup.data.health === undefined) {
      return 'Health: unchanged (this older backup has no health data).'
    }
    if (backup.data.health === null) {
      return 'Health: NORMAL (this backup has no state recorded).'
    }
    return 'Health: ' + backup.data.health.state.toUpperCase()
  }

  function describeBody(backup: BackupFile): string {
    const body = backup.data.body
    if (body === undefined) {
      return 'Body: unchanged (this older backup has no body data).'
    }
    if (body === null) {
      return 'Body: none in this backup.'
    }
    return `Body: ${body.heightCm} cm, ${body.weightKg} kg`
  }

  function describePlans(backup: BackupFile): string {
    const plans = backup.data.plans
    if (plans === undefined) {
      return 'Plans: unchanged (this older backup has no plans).'
    }
    const exercises = countExercises(backup)
    if (exercises === 0) {
      return 'Plans: none in this backup.'
    }
    const days = plans.filter((plan) => plan.exerciseIds.length > 0).length
    return `Plans: ${days} ${days === 1 ? 'day' : 'days'}, ${exercises} ${exercises === 1 ? 'exercise' : 'exercises'}.`
  }

  function describeSets(backup: BackupFile): string {
    const sets = backup.data.sets
    if (sets === undefined) {
      return 'Sets: unchanged (this older backup has no sets).'
    }
    if (sets.length === 0) {
      return 'Sets: none in this backup.'
    }
    return `Sets: ${sets.length.toLocaleString()} logged.`
  }

  function describeXpAwards(backup: BackupFile): string {
    const awards = backup.data.xpAwards
    if (awards === undefined) {
      return 'XP awards: unchanged (this older backup has none).'
    }
    if (awards.length === 0) {
      return 'XP awards: none in this backup.'
    }
    return `XP awards: ${awards.length.toLocaleString()}.`
  }

  // Warnings about body data, plans and logged sets that this import would replace or delete.
  function extraWarnings(backup: BackupFile): string[] {
    const touchesBody = backup.data.body !== undefined
    const touchesPlans = backup.data.plans !== undefined
    const touchesSets = backup.data.sets !== undefined
    const touchesAwards = backup.data.xpAwards !== undefined
    if (!touchesBody && !touchesPlans && !touchesSets && !touchesAwards) {
      return []
    }
    if (current === 'unknown') {
      return ['Could not check your current body data, plans, logged sets and XP award history.']
    }
    const warnings: string[] = []
    if (touchesBody && current.hasBody) {
      warnings.push(
        backup.data.body === null
          ? 'Your saved height and weight will be DELETED (this backup has none).'
          : 'Your saved height and weight will be replaced.',
      )
    }
    if (touchesPlans && current.planExercises > 0) {
      const plan = `Your workout plan (${current.planExercises} ${current.planExercises === 1 ? 'exercise' : 'exercises'})`
      warnings.push(
        countExercises(backup) === 0
          ? `${plan} will be DELETED (this backup has none).`
          : `${plan} will be replaced.`,
      )
    }
    if (touchesSets && current.setCount > 0) {
      const count = current.setCount
      const yours = `Your ${count.toLocaleString()} logged ${count === 1 ? 'set' : 'sets'}`
      warnings.push(
        backup.data.sets?.length === 0
          ? `${yours} will be DELETED (this backup has none).`
          : `${yours} will be replaced.`,
      )
    }
    if (touchesAwards && current.awardCount > 0) {
      const count = current.awardCount
      const history = `Your XP award history (${count.toLocaleString()} ${count === 1 ? 'entry' : 'entries'})`
      warnings.push(
        backup.data.xpAwards?.length === 0
          ? `${history} will be DELETED (this backup has none).`
          : `${history} will be replaced.`,
      )
    }
    return warnings
  }

  // Lists exactly what this import replaces and what it leaves alone.
  function describeReplaced(backup: BackupFile): string {
    const parts: [string, boolean][] = [
      ['health', backup.data.health !== undefined],
      ['body data', backup.data.body !== undefined],
      ['plans', backup.data.plans !== undefined],
      ['logged sets', backup.data.sets !== undefined],
      ['XP award history', backup.data.xpAwards !== undefined],
      // Only a validated version 8 file sets dayLogs; older files keep yours.
      ['day logs (weight, sleep, mood, water, meditation)', backup.data.dayLogs !== undefined],
    ]
    const replaced = ['profile']
    const kept: string[] = []
    for (const [name, included] of parts) {
      if (included) {
        replaced.push(name)
      } else {
        kept.push(name)
      }
    }
    let text = `Importing replaces: ${replaced.join(', ')}.`
    if (kept.length > 0) {
      const list = joinWords(kept)
      text += ` ${list.charAt(0).toUpperCase() + list.slice(1)} stay as they are.`
    }
    return text
  }

  const after = pending ? resultingHealth(pending) : null

  return (
    <section className="panel data-panel">
      <Collapsible
        id="more.data"
        title="DATA"
        headingLevel={2}
        summary="EXPORT AND IMPORT BACKUPS"
      >
        <p className="data-note">
          Backups are saved as a readable file and are NOT encrypted yet. Keep them private.
        </p>

        <div className="data-buttons">
          <button
            type="button"
            className="data-button"
            disabled={working}
            onClick={() => void handleExport()}
          >
            EXPORT BACKUP
          </button>
          <button
            type="button"
            className="data-button"
            disabled={working}
            onClick={() => fileInput.current?.click()}
          >
            IMPORT BACKUP
          </button>
        </div>
      </Collapsible>

      {/* Everything below stays OUTSIDE the section: the import preview, its
          warnings and every message are visible even when DATA is closed. */}

      <input
        ref={fileInput}
        className="data-file"
        type="file"
        accept=".json,application/json"
        onChange={(event) => void handleFile(event)}
      />

      {pending && (
        <div className="data-confirm">
          <p className="data-summary">{describeProfile(pending)}</p>
          <p className="data-summary">{describeHealth(pending)}</p>
          <p className="data-summary">{describeBody(pending)}</p>
          <p className="data-summary">{describePlans(pending)}</p>
          <p className="data-summary">{describeSets(pending)}</p>
          <p className="data-summary">{describeXpAwards(pending)}</p>
          {notices.map((notice) => (
            <p key={notice} className="data-warning">
              {notice}
            </p>
          ))}
          {after !== null && after !== currentHealth && (
            <p className="data-warning">
              Your health state will change from {currentHealth.toUpperCase()} to{' '}
              {after.toUpperCase()}.
            </p>
          )}
          {extraWarnings(pending).map((warning) => (
            <p key={warning} className="data-warning">
              {warning}
            </p>
          ))}
          <p className="data-warning">{describeReplaced(pending)}</p>
          <div className="data-buttons">
            <button
              type="button"
              className="data-button"
              disabled={working}
              onClick={() => void handleConfirm()}
            >
              REPLACE MY DATA
            </button>
            <button
              type="button"
              className="data-button data-button-dim"
              disabled={working}
              onClick={() => setPending(null)}
            >
              CANCEL
            </button>
          </div>
        </div>
      )}

      {working && <p className="data-msg">Working...</p>}

      {message && (
        <p className={message.kind === 'ok' ? 'data-msg data-ok' : 'data-msg data-error'}>
          {message.text}
        </p>
      )}
    </section>
  )
}

export default DataPanel