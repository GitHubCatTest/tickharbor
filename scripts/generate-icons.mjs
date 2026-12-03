#!/usr/bin/env node
/**
 * Generates the PNG icons required for PWA installability:
 *   public/icons/pwa-192.png           (192x192, purpose "any")
 *   public/icons/pwa-512.png           (512x512, purpose "any")
 *   public/icons/pwa-maskable-192.png  (192x192, purpose "maskable")
 *   public/icons/pwa-maskable-512.png  (512x512, purpose "maskable")
 *   public/icons/apple-touch-icon.png  (180x180, opaque, no rounded corners)
 *
 * The artwork reproduces public/favicon.svg programmatically (dark rounded
 * square, green trend arrow, grey baseline) so no raster assets or external
 * dependencies are needed. Re-run with `node scripts/generate-icons.mjs`
 * whenever the brand artwork changes.
 *
 * The glyph is scaled into the central ~72% of the canvas so the same file
 * satisfies the maskable safe zone (a circle of 80% diameter) as well as the
 * regular "any" purpose.
 */
import { deflateSync } from "node:zlib"
import { writeFileSync, mkdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

// ---------------------------------------------------------------------------
// Minimal PNG encoder (RGBA8, no interlace) — no external dependencies.
// ---------------------------------------------------------------------------
const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})

function crc32(buf) {
  let crc = -1
  for (let i = 0; i < buf.length; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ -1) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, "ascii"), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type RGBA
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0 // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ])
}

// ---------------------------------------------------------------------------
// Tiny rasterizer with single-pixel anti-aliasing via coverage blending.
// Coordinates are in the 64x64 viewBox space of favicon.svg, scaled up.
// ---------------------------------------------------------------------------
function createCanvas(size) {
  return { size, data: Buffer.alloc(size * size * 4) }
}

function blendPixel(canvas, x, y, r, g, b, alpha) {
  if (x < 0 || y < 0 || x >= canvas.size || y >= canvas.size || alpha <= 0) return
  const i = (y * canvas.size + x) * 4
  const a = Math.min(1, alpha)
  const inv = 1 - a
  const existing = canvas.data[i + 3] / 255
  // Simple source-over blend; layers are painted back-to-front and the
  // background is opaque, so treating colour channels independently is fine.
  canvas.data[i] = Math.round(r * a + canvas.data[i] * inv)
  canvas.data[i + 1] = Math.round(g * a + canvas.data[i + 1] * inv)
  canvas.data[i + 2] = Math.round(b * a + canvas.data[i + 2] * inv)
  canvas.data[i + 3] = Math.round(255 * Math.min(1, a + existing * inv))
}

function fillRoundedRect(canvas, x0, y0, x1, y1, radius, r, g, b) {
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
    for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) {
      const cx = Math.max(x0 + radius, Math.min(x1 - radius, x + 0.5))
      const cy = Math.max(y0 + radius, Math.min(y1 - radius, y + 0.5))
      const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
      const alpha = Math.max(0, Math.min(1, radius - dist + 0.5))
      if (alpha > 0) blendPixel(canvas, x, y, r, g, b, alpha)
    }
  }
}

function fillRect(canvas, x0, y0, x1, y1, r, g, b) {
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(canvas.size, Math.ceil(y1)); y++) {
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(canvas.size, Math.ceil(x1)); x++) {
      blendPixel(canvas, x, y, r, g, b, 1)
    }
  }
}

function strokeSegment(canvas, x1, y1, x2, y2, width, r, g, b) {
  const half = width / 2
  const minX = Math.max(0, Math.floor(Math.min(x1, x2) - half - 1))
  const maxX = Math.min(canvas.size - 1, Math.ceil(Math.max(x1, x2) + half + 1))
  const minY = Math.max(0, Math.floor(Math.min(y1, y2) - half - 1))
  const maxY = Math.min(canvas.size - 1, Math.ceil(Math.max(y1, y2) + half + 1))
  const dx = x2 - x1
  const dy = y2 - y1
  const lenSq = dx * dx + dy * dy
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5
      const py = y + 0.5
      let t = lenSq === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / lenSq
      t = Math.max(0, Math.min(1, t)) // clamping to the segment gives round caps
      const dist = Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
      const alpha = Math.max(0, Math.min(1, half - dist + 0.5))
      if (alpha > 0) blendPixel(canvas, x, y, r, g, b, alpha)
    }
  }
}

function strokePolyline(canvas, points, width, r, g, b) {
  for (let i = 0; i < points.length - 1; i++) {
    strokeSegment(canvas, points[i][0], points[i][1], points[i + 1][0], points[i + 1][1], width, r, g, b)
  }
}

// ---------------------------------------------------------------------------
// Artwork: favicon.svg shapes in a 64x64 space, scaled to fit `glyphBox`.
// ---------------------------------------------------------------------------
function renderIcon({ size, glyphScale, rounded, opaque }) {
  const canvas = createCanvas(size)

  const margin = (size * (1 - glyphScale)) / 2
  const scale = (size * glyphScale) / 64
  const px = (v) => margin + v * scale

  const bg = [0x0b, 0x12, 0x20]
  if (opaque) {
    fillRect(canvas, 0, 0, size, size, ...bg)
  } else if (rounded) {
    fillRoundedRect(canvas, 0, 0, size - 1, size - 1, size * 0.08, ...bg)
  }

  const green = [0x35, 0xd0, 0xa5]
  const grey = [0x52, 0x62, 0x7a]
  const w = 5 * scale

  // Trend arrow: M14 43 25 32l8 8 17-19
  strokePolyline(
    canvas,
    [
      [px(14), px(43)],
      [px(25), px(32)],
      [px(33), px(40)],
      [px(50), px(21)],
    ],
    w,
    ...green
  )
  // Arrow head: M40 21h10v10
  strokePolyline(
    canvas,
    [
      [px(40), px(21)],
      [px(50), px(21)],
      [px(50), px(31)],
    ],
    w,
    ...green
  )
  // Baseline: M14 50h36 (width 3 in the svg)
  strokeSegment(canvas, px(14), px(50), px(50), px(50), 3 * scale, ...grey)

  return encodePng(size, size, canvas.data)
}

function writeIcon(relPath, png) {
  const dest = join(root, "public", relPath)
  mkdirSync(dirname(dest), { recursive: true })
  writeFileSync(dest, png)
  console.log(`wrote public/${relPath} (${(png.length / 1024).toFixed(1)} KiB)`)
}

// "any" icons: rounded corners, glyph filling most of the canvas.
writeIcon("icons/pwa-192.png", renderIcon({ size: 192, glyphScale: 0.9, rounded: true, opaque: false }))
writeIcon("icons/pwa-512.png", renderIcon({ size: 512, glyphScale: 0.9, rounded: true, opaque: false }))
// Maskable icons: full-bleed opaque background, glyph inside the central 72%
// so it survives the maskable safe zone (a circle of 80% diameter).
writeIcon("icons/pwa-maskable-192.png", renderIcon({ size: 192, glyphScale: 0.72, rounded: false, opaque: true }))
writeIcon("icons/pwa-maskable-512.png", renderIcon({ size: 512, glyphScale: 0.72, rounded: false, opaque: true }))
// Apple touch icons must be fully opaque; iOS applies its own corner mask.
writeIcon("icons/apple-touch-icon.png", renderIcon({ size: 180, glyphScale: 0.8, rounded: false, opaque: true }))
