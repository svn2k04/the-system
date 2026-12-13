import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

// The address the app lives under. iPhone data is tied to this address:
// choose it once. For a host at the root of a domain this would be '/'.
const BASE = '/the-system/'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as {
  version: string
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

// Local time on the build machine, e.g. "2026-12-13 14:05".
function buildStamp(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function listFiles(dir: string): string[] {
  const result: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) result.push(...listFiles(full))
    else if (entry.isFile()) result.push(full)
  }
  return result
}

// Writes dist/sw.js after a production build: the list of every built file
// plus a version made from their contents, followed by pwa/sw-template.js.
// apply: 'build' means it never runs on the dev server.
function serviceWorkerPlugin(): Plugin {
  let outDir = 'dist'
  return {
    name: 'the-system-sw',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    closeBundle() {
      const files = listFiles(outDir)
        .map((file) => relative(outDir, file).split(sep).join('/'))
        .filter((file) => file !== 'sw.js')
        .sort()
      const hash = createHash('sha256')
      for (const file of files) {
        hash.update(file)
        hash.update(readFileSync(join(outDir, file)))
      }
      const version = hash.digest('hex').slice(0, 12)
      const template = readFileSync(new URL('./pwa/sw-template.js', import.meta.url), 'utf8')
      const header =
        `const VERSION = ${JSON.stringify(version)}\n` +
        `const PRECACHE = ${JSON.stringify(files, null, 2)}\n\n`
      writeFileSync(join(outDir, 'sw.js'), header + template)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  base: BASE,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_DATE__: JSON.stringify(buildStamp(new Date())),
  },
  plugins: [react(), serviceWorkerPlugin()],
})
