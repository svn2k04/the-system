// Must stay the FIRST import: records viewport numbers at the very start
// (only when the hidden debug readout is turned on; otherwise does nothing).
import './screens/viewportProbe'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/orbitron/500.css'
import '@fontsource/orbitron/700.css'
import '@fontsource/rajdhani/400.css'
import '@fontsource/rajdhani/600.css'
import './index.css'
import App from './App.tsx'
import { registerServiceWorker } from './pwa/registerSW'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// Production builds only; does nothing on the dev server.
registerServiceWorker()