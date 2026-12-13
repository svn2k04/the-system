import { create } from 'zustand'

// Registers the service worker (production builds only) and tracks whether
// a new version is waiting. The new version is applied only when the user
// taps RESTART (applyUpdate). The service worker never touches IndexedDB.

interface UpdateState {
  updateReady: boolean
  applyUpdate: () => void
}

let waitingWorker: ServiceWorker | null = null
let userAskedRestart = false
let reloading = false

export const useUpdateStore = create<UpdateState>()(() => ({
  updateReady: false,
  applyUpdate: () => {
    if (!waitingWorker) return
    userAskedRestart = true
    waitingWorker.postMessage('SKIP_WAITING')
  },
}))

function markWaiting(worker: ServiceWorker): void {
  waitingWorker = worker
  useUpdateStore.setState({ updateReady: true })
}

async function register(base: string): Promise<void> {
  try {
    const registration = await navigator.serviceWorker.register(`${base}sw.js`, { scope: base })

    // A new version already downloaded earlier and still waiting.
    if (registration.waiting && navigator.serviceWorker.controller) {
      markWaiting(registration.waiting)
    }

    // A new version found while the app is open.
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing
      if (!installing) return
      installing.addEventListener('statechange', () => {
        // 'installed' with an existing controller = an update is waiting.
        // Without a controller it is the very first install: no banner.
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          markWaiting(installing)
        }
      })
    })

    // Check for a new version whenever the app comes back to the foreground.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        registration.update().catch(() => {
          // Offline or server unreachable: try again next time.
        })
      }
    })
  } catch (error) {
    console.error('Service worker registration failed.', error)
  }
}

export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  const base = import.meta.env.BASE_URL

  // Reload once, and only after the user tapped RESTART.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!userAskedRestart || reloading) return
    reloading = true
    window.location.reload()
  })

  if (document.readyState === 'complete') {
    void register(base)
  } else {
    window.addEventListener('load', () => void register(base), { once: true })
  }
}
