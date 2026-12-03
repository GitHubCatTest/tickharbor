#!/usr/bin/env node
/**
 * Generates dist/sw.js from the public/sw.js template after `vite build`.
 *
 *  - Inlines public/sw-core.js (pure decision logic) into the worker.
 *  - Stamps CACHE_VERSION with a content hash of the whole build output, so the
 *    browser only reinstalls the worker when the shell actually changed.
 *  - Injects the precache manifest: every build artifact the offline shell
 *    needs, as scope-relative paths (correct for GitHub Pages subpaths).
 *
 * Exclusions:
 *  - sw.js itself (it is being generated; the browser manages worker updates)
 *  - sw-core.js (inlined into the worker, never requested at runtime)
 *  - preview.jpg (marketing asset not referenced by the app)
 */
import { createHash } from "node:crypto"
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { join, dirname, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const distDir = join(root, "dist")

const EXCLUDED = new Set(["sw.js", "sw-core.js", "preview.jpg"])

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir).sort()) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walk(full))
    else out.push(full)
  }
  return out
}

const files = walk(distDir)
const entries = []
const hash = createHash("sha256")
let totalBytes = 0

for (const file of files) {
  const rel = relative(distDir, file).split(sep).join("/")
  const content = readFileSync(file)
  if (!EXCLUDED.has(rel)) {
    entries.push(rel)
    totalBytes += content.length
  }
  // Even excluded files feed the version hash: the worker must not be treated
  // as byte-identical across builds that differ in ways we care about.
  hash.update(rel)
  hash.update("\0")
  hash.update(content)
  hash.update("\0")
}

entries.sort()

const version = hash.digest("hex").slice(0, 16)
const template = readFileSync(join(root, "public", "sw.js"), "utf8")
const coreSource = readFileSync(join(root, "public", "sw-core.js"), "utf8")

if (entries.some((entry) => entry.includes("'") || entry.includes("\\"))) {
  throw new Error("precache entry contains a character unsafe for template injection")
}

let output = template
  .replace(
    "* TickHarbor service worker — TEMPLATE.",
    "* TickHarbor service worker — GENERATED FILE. Do not edit; edit public/sw.js instead."
  )
  .replace("* This file is the source template.", "* Generated from the public/sw.js template.")
  .replace("/*__SW_CORE_INLINE__*/", () => coreSource)
  .replaceAll("__CACHE_VERSION__", () => version)
  .replace("'__PRECACHE_MANIFEST_JSON__'", () => JSON.stringify(JSON.stringify(entries)))

for (const token of ["__SW_CORE_INLINE__", "__CACHE_VERSION__", "__PRECACHE_MANIFEST_JSON__"]) {
  if (output.includes(token)) {
    throw new Error(`unreplaced template token remains in dist/sw.js: ${token}`)
  }
}

writeFileSync(join(distDir, "sw.js"), output)
console.log(
  `dist/sw.js generated: version=${version}, ${entries.length} precached files, ` +
    `${(totalBytes / 1024 / 1024).toFixed(2)} MiB shell`
)
