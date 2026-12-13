// Draws THE SYSTEM's original app icon and writes it as PNG files.
// Design: a blue hexagon outline with an angular "S" made of five bars,
// on the app's dark background. Uses Node built-ins only (no packages).
//
// Run once from the project folder:  node scripts/make-icons.mjs
// Output: public/icons/icon-192.png, icon-512.png, apple-touch-icon.png
//
// The shapes use the same numbers as public/favicon.svg (a 100 x 100 grid).

import { mkdirSync, writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'

const BACKGROUND = [0x02, 0x04, 0x0a] // #02040a
const INSIDE = [0x07, 0x0d, 0x1a] // #070d1a (panel colour)
const BLUE = [0x2e, 0x9b, 0xff] // #2e9bff

// Pointy-top hexagon centred at (50, 50), measured by its apothem
// (distance from the centre to the middle of each side).
const OUTER_APOTHEM = 33
const INNER_APOTHEM = 29
const SQRT3_2 = Math.sqrt(3) / 2

function insideHexagon(x, y, apothem) {
  const dx = Math.abs(x - 50)
  const dy = Math.abs(y - 50)
  return dx <= apothem && 0.5 * dx + SQRT3_2 * dy <= apothem
}

// The "S": [x, y, width, height] on the 100 x 100 grid.
const BARS = [
  [37, 30, 26, 6], // top
  [37, 30, 6, 23], // upper left
  [37, 47, 26, 6], // middle
  [57, 47, 6, 23], // lower right
  [37, 64, 26, 6], // bottom
]

function insideBar(x, y) {
  return BARS.some(([bx, by, w, h]) => x >= bx && x <= bx + w && y >= by && y <= by + h)
}

function colourAt(x, y) {
  if (insideBar(x, y)) return BLUE
  if (insideHexagon(x, y, INNER_APOTHEM)) return INSIDE
  if (insideHexagon(x, y, OUTER_APOTHEM)) return BLUE
  return BACKGROUND
}

// 4 x 4 samples per pixel for smooth edges.
const SAMPLES = 4

function drawIcon(size) {
  const rowLength = size * 3 + 1
  const raw = Buffer.alloc(rowLength * size)
  for (let py = 0; py < size; py++) {
    raw[py * rowLength] = 0 // PNG filter type: none
    for (let px = 0; px < size; px++) {
      let r = 0
      let g = 0
      let b = 0
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const x = ((px + (sx + 0.5) / SAMPLES) / size) * 100
          const y = ((py + (sy + 0.5) / SAMPLES) / size) * 100
          const c = colourAt(x, y)
          r += c[0]
          g += c[1]
          b += c[2]
        }
      }
      const n = SAMPLES * SAMPLES
      const offset = py * rowLength + 1 + px * 3
      raw[offset] = Math.round(r / n)
      raw[offset + 1] = Math.round(g / n)
      raw[offset + 2] = Math.round(b / n)
    }
  }
  return encodePng(size, size, raw)
}

// --- Minimal PNG writer (8-bit RGB, no transparency) ---

const CRC_TABLE = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  CRC_TABLE[n] = c >>> 0
}

function crc32(buffer) {
  let c = 0xffffffff
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(typeAndData))
  return Buffer.concat([length, typeAndData, crc])
}

function encodePng(width, height, raw) {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // bit depth
  header[9] = 2 // colour type: RGB
  header[10] = 0 // compression
  header[11] = 0 // filter
  header[12] = 0 // no interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

// --- Write the files ---

const outDir = new URL('../public/icons/', import.meta.url)
mkdirSync(outDir, { recursive: true })

const ICONS = [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['apple-touch-icon.png', 180],
]

for (const [name, size] of ICONS) {
  writeFileSync(new URL(name, outDir), drawIcon(size))
  console.log(`Wrote public/icons/${name} (${size} x ${size})`)
}
