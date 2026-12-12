import { db } from './db'
import type { HealthRecord, HealthState, Profile } from './db'

export const BACKUP_FORMAT = 'the-system-backup'
export const BACKUP_VERSION = 2

const PROFILE_ID = 1
const HEALTH_ID = 1
const MAX_NAME_LENGTH = 24
const MAX_FILE_CHARS = 1000000

export interface BackupFile {
  format: string
  version: number
  exportedAt: number
  data: {
    profile: Profile | null
    // undefined = not part of this backup (version 1), so current health is kept.
    // null = the backup had no health record.
    health?: HealthRecord | null
  }
}

export type ParseResult =
  | { ok: true; backup: BackupFile }
  | { ok: false; error: string }

export async function buildBackup(): Promise<BackupFile> {
  const profile = await db.profile.get(PROFILE_ID)
  const health = await db.health.get(HEALTH_ID)
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: Date.now(),
    data: { profile: profile ?? null, health: health ?? null },
  }
}

export function backupToText(backup: BackupFile): string {
  return JSON.stringify(backup, null, 2)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isHealthState(value: unknown): value is HealthState {
  return value === 'normal' || value === 'restricted' || value === 'recovery'
}

function validateProfile(value: unknown): Profile | string {
  if (!isRecord(value)) {
    return 'Profile data is not valid.'
  }
  const name = value.hunterName
  if (typeof name !== 'string') {
    return 'Hunter name is missing.'
  }
  const trimmed = name.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_NAME_LENGTH) {
    return 'Hunter name is empty or too long.'
  }
  if (!isCount(value.createdAt) || value.createdAt === 0) {
    return 'Creation date is not valid.'
  }
  if (!isCount(value.hunterXp) || !isCount(value.physicalXp)) {
    return 'XP values are not valid.'
  }
  // Build a clean object. Unknown fields in the file are ignored.
  return {
    id: PROFILE_ID,
    hunterName: trimmed,
    createdAt: value.createdAt,
    hunterXp: value.hunterXp,
    physicalXp: value.physicalXp,
  }
}

function validateHealth(value: unknown): HealthRecord | string {
  if (!isRecord(value)) {
    return 'Health data is not valid.'
  }
  if (!isHealthState(value.state)) {
    return 'Health state is not valid.'
  }
  if (!isCount(value.changedAt) || value.changedAt === 0) {
    return 'Health change date is not valid.'
  }
  return { id: HEALTH_ID, state: value.state, changedAt: value.changedAt }
}

// Checks a backup file's text. Never touches the database.
export function parseBackup(text: string): ParseResult {
  if (text.length > MAX_FILE_CHARS) {
    return { ok: false, error: 'File is too large to be a backup.' }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: 'File is not a valid backup.' }
  }

  if (!isRecord(parsed) || parsed.format !== BACKUP_FORMAT) {
    return { ok: false, error: 'This is not a THE SYSTEM backup file.' }
  }
  if (!isCount(parsed.version) || parsed.version < 1) {
    return { ok: false, error: 'Backup version is missing.' }
  }
  if (parsed.version > BACKUP_VERSION) {
    return {
      ok: false,
      error: 'This backup was made by a newer version of the app.',
    }
  }
  if (!isCount(parsed.exportedAt)) {
    return { ok: false, error: 'Backup date is not valid.' }
  }
  if (!isRecord(parsed.data)) {
    return { ok: false, error: 'Backup contents are missing.' }
  }

  let profile: Profile | null = null
  if (parsed.data.profile !== null && parsed.data.profile !== undefined) {
    const result = validateProfile(parsed.data.profile)
    if (typeof result === 'string') {
      return { ok: false, error: result }
    }
    profile = result
  }

  // Version 1 files have no health data: leave current health untouched.
  if (parsed.version === 1) {
    return {
      ok: true,
      backup: {
        format: BACKUP_FORMAT,
        version: parsed.version,
        exportedAt: parsed.exportedAt,
        data: { profile },
      },
    }
  }

  // Version 2 and above must state health explicitly (a record, or null).
  if (parsed.data.health === undefined) {
    return { ok: false, error: 'Health data is missing from this backup.' }
  }
  let health: HealthRecord | null = null
  if (parsed.data.health !== null) {
    const result = validateHealth(parsed.data.health)
    if (typeof result === 'string') {
      return { ok: false, error: result }
    }
    health = result
  }

  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      version: parsed.version,
      exportedAt: parsed.exportedAt,
      data: { profile, health },
    },
  }
}

// Replaces local data with a backup that has already passed parseBackup.
export async function applyBackup(backup: BackupFile): Promise<void> {
  await db.transaction('rw', db.profile, db.health, async () => {
    await db.profile.clear()
    if (backup.data.profile) {
      await db.profile.put(backup.data.profile)
    }
    // Only touch health when the backup actually includes it.
    if (backup.data.health !== undefined) {
      await db.health.clear()
      if (backup.data.health) {
        await db.health.put(backup.data.health)
      }
    }
  })
}