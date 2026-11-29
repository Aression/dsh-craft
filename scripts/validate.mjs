#!/usr/bin/env node
// Structural validation for the dsh-craft bundle. Runs in CI and locally via `npm run validate`.
// Checks the bundle manifest, the preset patch, locales, the web search provider wiring, and the
// v2 skill contract documented in docs/SKILL-SPEC.md.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs'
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

// ── skills (v2 contract) ─────────────────────────────────────────────────────
const REQUIRED_SECTIONS = [
  '## 机器可读契约',
  '## 何时使用',
  '## 输入与前置',
  '## 门禁',
  '## 执行流程',
  '## 退出标准',
  '## 失败与停止',
  '## 输出模板',
  '## 反例',
]
const ON_FAIL = new Set(['STOP_AND_REPORT', 'ASK_USER', 'RETRY_ONCE', 'FALLBACK'])
const TOOLS = new Set([
  'read', 'write', 'edit', 'grep', 'glob', 'pwsh', 'bash', 'todo_write',
  'ask_user_question', 'web_search', 'web_fetch', 'skill', 'subagent', 'none',
])

const skillsDir = join(root, 'skills')
const dirs = existsSync(skillsDir)
  ? readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory())
  : []
if (dirs.length === 0) fail('skills/: no skill directories found')
const skillNames = new Set()

function headingIndex(body, heading) {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = body.match(new RegExp(`^${escaped}$`, 'm'))
  return match === null ? -1 : match.index
}

function sectionOf(body, heading) {
  const start = headingIndex(body, heading)
  if (start < 0) return ''
  const rest = body.slice(start + heading.length)
  const next = rest.search(/^## /m)
  return next < 0 ? rest : rest.slice(0, next)
}

for (const dir of dirs) {
  const file = join(skillsDir, dir.name, 'SKILL.md')
  if (!existsSync(file)) { fail(`skills/${dir.name}: SKILL.md missing`); continue }
  const text = readFileSync(file, 'utf8')
  const size = statSync(file).size
  const lines = text.split('\n').length
  if (size > 12 * 1024) fail(`skills/${dir.name}: SKILL.md is ${size} bytes (> 12 KB)`)
  if (lines > 260) fail(`skills/${dir.name}: SKILL.md is ${lines} lines (> 260)`)
  if (/TODO|TBD|FIXME|待补充|占位/.test(text)) fail(`skills/${dir.name}: placeholder text found`)

  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  if (!fm) { fail(`skills/${dir.name}: frontmatter missing`); continue }
  let meta
  try {
    meta = yaml.load(fm[1])
  } catch (error) {
    fail(`skills/${dir.name}: frontmatter is not valid YAML (${error.message})`)
    continue
  }
  if (!meta?.name) fail(`skills/${dir.name}: frontmatter name missing`)
  else if (!/^[a-z0-9-]+$/.test(meta.name)) fail(`skills/${dir.name}: name must be kebab-case, got ${meta.name}`)
  else if (meta.name !== dir.name) fail(`skills/${dir.name}: frontmatter name (${meta.name}) must equal the directory name`)
  if (!meta?.description) fail(`skills/${dir.name}: description missing`)
  else if (meta.description.length > 120) fail(`skills/${dir.name}: description is ${meta.description.length} chars (> 120)`)
  if (!meta?.whenToUse) fail(`skills/${dir.name}: whenToUse missing`)
  if (meta?.metadata?.version !== 2) fail(`skills/${dir.name}: metadata.version must be 2`)
  if (meta?.metadata?.craft !== true) fail(`skills/${dir.name}: metadata.craft must be true`)
  if (skillNames.has(meta?.name)) fail(`duplicate skill name: ${meta?.name}`)
  skillNames.add(meta?.name)

  for (const heading of REQUIRED_SECTIONS) {
    if (headingIndex(text, heading) < 0) fail(`skills/${dir.name}: missing section ${heading}`)
  }
  const positions = REQUIRED_SECTIONS.map((heading) => headingIndex(text, heading))
  for (let index = 1; index < positions.length; index += 1) {
    if (positions[index] < positions[index - 1]) {
      fail(`skills/${dir.name}: section ${REQUIRED_SECTIONS[index]} is out of order`)
    }
  }

  const blockMatch = text.match(/## 机器可读契约\s*\n+```yaml\r?\n([\s\S]*?)```/)
  if (!blockMatch) { fail(`skills/${dir.name}: machine-readable YAML block missing`); continue }
  let contract
  try {
    contract = yaml.load(blockMatch[1])
  } catch (error) {
    fail(`skills/${dir.name}: machine block is not valid YAML (${error.message})`)
    continue
  }
  if (contract?.skill !== meta?.name) fail(`skills/${dir.name}: contract.skill must equal frontmatter name`)
  if (contract?.version !== 2) fail(`skills/${dir.name}: contract.version must be 2`)
  const gates = Array.isArray(contract?.gates) ? contract.gates : []
  const steps = Array.isArray(contract?.steps) ? contract.steps : []
  const done = Array.isArray(contract?.done) ? contract.done : []
  if (gates.length < 3) fail(`skills/${dir.name}: needs >= 3 gates, got ${gates.length}`)
  if (steps.length < 4) fail(`skills/${dir.name}: needs >= 4 steps, got ${steps.length}`)
  if (done.length < 3) fail(`skills/${dir.name}: needs >= 3 done items, got ${done.length}`)
  if (!Array.isArray(contract?.stop_rules) || contract.stop_rules.length === 0) {
    fail(`skills/${dir.name}: stop_rules must be a non-empty list`)
  }
  if (!Array.isArray(contract?.outputs) || contract.outputs.length === 0) {
    fail(`skills/${dir.name}: outputs must be a non-empty list`)
  }

  const seenIds = new Set()
  for (const [index, gate] of gates.entries()) {
    const expected = `G${index + 1}`
    if (gate?.id !== expected) fail(`skills/${dir.name}: gate #${index + 1} id must be ${expected}, got ${gate?.id}`)
    if (seenIds.has(gate?.id)) fail(`skills/${dir.name}: duplicate id ${gate?.id}`)
    seenIds.add(gate?.id)
    for (const key of ['when', 'check', 'evidence', 'on_fail']) {
      if (!gate?.[key]) fail(`skills/${dir.name}: gate ${gate?.id} missing ${key}`)
    }
    if (!ON_FAIL.has(gate?.on_fail)) fail(`skills/${dir.name}: gate ${gate?.id} on_fail must be one of ${[...ON_FAIL].join('/')}`)
  }
  for (const [index, step] of steps.entries()) {
    const expected = `S${index + 1}`
    if (step?.id !== expected) fail(`skills/${dir.name}: step #${index + 1} id must be ${expected}, got ${step?.id}`)
    if (seenIds.has(step?.id)) fail(`skills/${dir.name}: duplicate id ${step?.id}`)
    seenIds.add(step?.id)
    for (const key of ['action', 'tool', 'pass', 'artifact']) {
      if (!step?.[key]) fail(`skills/${dir.name}: step ${step?.id} missing ${key}`)
    }
    if (!TOOLS.has(step?.tool)) fail(`skills/${dir.name}: step ${step?.id} tool must be one of ${[...TOOLS].join('/')}`)
  }
  for (const [index, item] of done.entries()) {
    const expected = `D${index + 1}`
    if (item?.id !== expected) fail(`skills/${dir.name}: done #${index + 1} id must be ${expected}, got ${item?.id}`)
    if (seenIds.has(item?.id)) fail(`skills/${dir.name}: duplicate id ${item?.id}`)
    seenIds.add(item?.id)
    for (const key of ['criterion', 'evidence']) {
      if (!item?.[key]) fail(`skills/${dir.name}: done ${item?.id} missing ${key}`)
    }
  }

  // Prose tables must list exactly the same IDs as the machine block.
  const sectionIds = (heading, prefix, count) => {
    const section = sectionOf(text, heading)
    const quoted = new Set(section.match(new RegExp(`\\b${prefix}\\d+\\b`, 'g')) ?? [])
    return { quoted, count }
  }
  const gateIds = sectionIds('## 门禁', 'G', gates.length)
  const stepIds = sectionIds('## 执行流程', 'S', steps.length)
  const doneIds = sectionIds('## 退出标准', 'D', done.length)
  for (const [index, gate] of gates.entries()) {
    if (!gateIds.quoted.has(`G${index + 1}`)) fail(`skills/${dir.name}: prose gate table missing G${index + 1}`)
  }
  for (const [index] of steps.entries()) {
    if (!stepIds.quoted.has(`S${index + 1}`)) fail(`skills/${dir.name}: prose flow missing S${index + 1}`)
  }
  for (const [index] of done.entries()) {
    if (!doneIds.quoted.has(`D${index + 1}`)) fail(`skills/${dir.name}: prose done list missing D${index + 1}`)
  }
  if (gateIds.quoted.size !== gates.length) fail(`skills/${dir.name}: prose gate table lists ${gateIds.quoted.size} ids, contract has ${gates.length}`)
  if (stepIds.quoted.size !== steps.length) fail(`skills/${dir.name}: prose flow lists ${stepIds.quoted.size} ids, contract has ${steps.length}`)
  if (doneIds.quoted.size !== done.length) fail(`skills/${dir.name}: prose done list lists ${doneIds.quoted.size} ids, contract has ${done.length}`)

  // Exactly one fenced yaml block.
  const yamlBlocks = text.match(/```yaml/g) ?? []
  if (yamlBlocks.length !== 1) fail(`skills/${dir.name}: expected exactly 1 yaml block, found ${yamlBlocks.length}`)

  ok(`skill ${meta?.name} (${lines} lines, gates ${gates.length}, steps ${steps.length}, done ${done.length})`)
}

// ── report ────────────────────────────────────────────────────────────────────
for (const n of notes) console.log(`  ok  ${n}`)
if (errors.length > 0) {
  console.error(`\n${errors.length} error(s):`)
  for (const e of errors) console.error(`  - ${e}`)
  process.exit(1)
}
console.log(`\nvalidate: OK (${notes.length} checks)`)
