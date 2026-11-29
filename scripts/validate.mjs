#!/usr/bin/env node
// Structural validation for the dsh-craft bundle. Runs in CI and locally via `npm run validate`.
// It checks the bundle manifest, the preset patch, locales and skill frontmatter.
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import yaml from 'js-yaml'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const errors = []
const notes = []

const fail = (msg) => errors.push(msg)
const ok = (msg) => notes.push(msg)

// ── package.json ──────────────────────────────────────────────────────────────
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
if (!pkg.name || !pkg.version) fail('package.json: name/version missing')
if (!pkg.dsh?.bundle?.patch) fail('package.json: dsh.bundle.patch missing')
const patchPath = join(root, pkg.dsh?.bundle?.patch ?? 'cordis.patch.yml')
if (!existsSync(patchPath)) fail(`bundle patch not found: ${patchPath}`)
else ok(`bundle patch: ${pkg.dsh.bundle.patch}`)

// ── patch YAML ────────────────────────────────────────────────────────────────
// The DSH loader evaluates `!!js` expressions; plain js-yaml needs the tag registered.
const JsTag = new yaml.Type('tag:yaml.org,2002:js', {
  kind: 'scalar',
  construct: (data) => String(data),
})
const schema = yaml.DEFAULT_SCHEMA.extend([JsTag])

const patch = yaml.load(readFileSync(patchPath, 'utf8'), { schema })
if (!Array.isArray(patch) || patch.length === 0) fail('patch must be a non-empty YAML array')
const insert = patch[0]?.insert
if (!Array.isArray(insert) || insert.length === 0) fail('patch must start with an `insert` list')

const rows = insert ?? []
const presetRows = rows.filter((r) => r.name === '@deepseek-ai/dsh-agent-preset')
if (presetRows.length !== 1) fail(`expected exactly 1 @deepseek-ai/dsh-agent-preset row, got ${presetRows.length}`)
for (const row of presetRows) {
  const cfg = row.config ?? {}
  if (!row.id) fail('preset row: id missing')
  if (!/^[a-z0-9-]+$/.test(cfg.id ?? '')) fail(`preset config.id must be lowercase letters/digits/hyphens, got ${cfg.id}`)
  if (!cfg.name) fail('preset config.name missing')
  if (!cfg.description) fail('preset config.description missing')
  if (!Number.isInteger(cfg.order)) fail('preset config.order must be an integer')
  if (!Array.isArray(cfg.plugins) || cfg.plugins.length === 0) fail('preset config.plugins must be a non-empty list')

  const seen = new Set()
  let count = 0
  const walk = (plugins, depth) => {
    for (const plugin of plugins ?? []) {
      count += 1
      if (!plugin.id) fail(`plugin row missing id at depth ${depth}`)
      if (seen.has(plugin.id)) fail(`duplicate plugin row id: ${plugin.id}`)
      seen.add(plugin.id)
      if (plugin.name === 'cordis:group') {
        if (!Array.isArray(plugin.config)) fail(`group ${plugin.id}: config must be a list`)
        if (!plugin.isolate || typeof plugin.isolate !== 'object') fail(`group ${plugin.id}: isolate missing`)
        walk(plugin.config, depth + 1)
        continue
      }
      if (typeof plugin.name !== 'string' || !plugin.name) fail(`plugin ${plugin.id}: name missing`)
      if (!plugin.name.startsWith('@deepseek-ai/') && plugin.name !== 'cordis:group') {
        fail(`plugin ${plugin.id}: unexpected module ${plugin.name}`)
      }
    }
  }
  walk(cfg.plugins, 0)
  ok(`preset ${cfg.id} (${cfg.name}) with ${count} plugin rows`)
}

// ── locales ───────────────────────────────────────────────────────────────────
for (const lang of ['zh', 'en']) {
  const file = join(root, 'locale', `${lang}.json`)
  if (!existsSync(file)) { fail(`locale missing: locale/${lang}.json`); continue }
  const meta = JSON.parse(readFileSync(file, 'utf8')).meta ?? {}
  if (!meta.title) fail(`locale/${lang}.json: meta.title missing`)
  if (!meta.description) fail(`locale/${lang}.json: meta.description missing`)
  ok(`locale ${lang}: ${meta.title}`)
}

// ── skills ────────────────────────────────────────────────────────────────────
const skillsDir = join(root, 'skills')
const dirs = existsSync(skillsDir) ? readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory()) : []
if (dirs.length === 0) fail('skills/: no skill directories found')
const names = new Set()
for (const dir of dirs) {
  const file = join(skillsDir, dir.name, 'SKILL.md')
  if (!existsSync(file)) { fail(`skills/${dir.name}: SKILL.md missing`); continue }
  const text = readFileSync(file, 'utf8')
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!match) { fail(`skills/${dir.name}/SKILL.md: frontmatter missing`); continue }
  const fm = yaml.load(match[1])
  if (!fm?.name) fail(`skills/${dir.name}: frontmatter name missing`)
  else if (!/^[a-z0-9-]+$/.test(fm.name)) fail(`skills/${dir.name}: name must be kebab-case, got ${fm.name}`)
  else if (fm.name !== dir.name) fail(`skills/${dir.name}: frontmatter name (${fm.name}) must equal the directory name`)
  if (!fm?.description) fail(`skills/${dir.name}: frontmatter description missing`)
  if (names.has(fm?.name)) fail(`duplicate skill name: ${fm?.name}`)
  names.add(fm?.name)
  ok(`skill ${fm?.name ?? dir.name}`)
}

// ── web search provider ───────────────────────────────────────────────────────
const searchModule = join(root, 'lib', 'web-search.js')
let providerId
if (!existsSync(searchModule)) {
  fail('lib/web-search.js missing')
} else {
  const source = readFileSync(searchModule, 'utf8')
  const match = source.match(/export const PROVIDER_ID = '([a-z0-9-]+)'/)
  if (!match) fail('lib/web-search.js: PROVIDER_ID export missing')
  else providerId = match[1]
  const syntax = spawnSync(process.execPath, ['--check', searchModule], { encoding: 'utf8' })
  if (syntax.status !== 0) fail(`lib/web-search.js: syntax error\n${syntax.stderr}`)
  if (pkg.exports?.['./web-search'] === undefined) fail('package.json: exports["./web-search"] missing')
  const providerRows = rows.filter((row) => row.name === 'dsh-craft/web-search')
  if (providerRows.length !== 1) fail(`expected 1 dsh-craft/web-search row, got ${providerRows.length}`)
  const pinned = patch.find((entry) => entry.id === 'web' && entry.name === '@deepseek-ai/dsh-web')
  if (pinned === undefined) fail('patch: web row override pinning the search provider missing')
  else if (pinned.config?.searchProvider !== providerId) {
    fail(`patch: web.searchProvider (${pinned.config?.searchProvider}) must equal PROVIDER_ID (${providerId})`)
  }
  else if (pinned.config?.fetchProvider === undefined) fail('patch: web row override must restate fetchProvider')
  if (providerId !== undefined) ok(`web search provider ${providerId} wired and pinned`)
}

// ── report ────────────────────────────────────────────────────────────────────
for (const n of notes) console.log(`  ok  ${n}`)
if (errors.length > 0) {
  console.error(`\n${errors.length} error(s):`)
  for (const e of errors) console.error(`  - ${e}`)
  process.exit(1)
}
console.log(`\nvalidate: OK (${notes.length} checks)`)
