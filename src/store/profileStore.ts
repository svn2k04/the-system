import { create } from 'zustand'
import { db } from '../storage/db'
import type { Profile } from '../storage/db'

type Status = 'loading' | 'none' | 'ready' | 'error'

const PROFILE_ID = 1
const MAX_NAME_LENGTH = 24

interface ProfileState {
  status: Status
  profile: Profile | null
  errorMessage: string | null
  load: () => Promise<void>
  createProfile: (hunterName: string) => Promise<void>
}

export const useProfileStore = create<ProfileState>((set) => ({
  status: 'loading',
  profile: null,
  errorMessage: null,

  load: async () => {
    try {
      const saved = await db.profile.get(PROFILE_ID)
      if (saved) {
        set({ status: 'ready', profile: saved, errorMessage: null })
      } else {
        set({ status: 'none', profile: null, errorMessage: null })
      }
    } catch (error) {
      set({
        status: 'error',
        profile: null,
        errorMessage: 'Could not read local storage: ' + String(error),
      })
    }
  },

  createProfile: async (hunterName: string) => {
    const name = hunterName.trim().slice(0, MAX_NAME_LENGTH)
    if (name.length === 0) {
      return
    }
    const newProfile: Profile = {
      id: PROFILE_ID,
      hunterName: name,
      createdAt: Date.now(),
      hunterXp: 0,
      physicalXp: 0,
    }
    try {
      await db.profile.put(newProfile)
      set({ status: 'ready', profile: newProfile, errorMessage: null })
    } catch (error) {
      set({
        status: 'error',
        errorMessage: 'Could not save to local storage: ' + String(error),
      })
    }
  },
}))