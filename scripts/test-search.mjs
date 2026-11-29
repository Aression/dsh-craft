#!/usr/bin/env node
// Network smoke test for lib/web-search.js. Not part of CI (it needs internet access).
//   node scripts/test-search.mjs            # direct, bing backend
//   CRAFT_PROXY=http://127.0.0.1:7897 node scripts/test-search.mjs --backend bing
//   DSH_INSTALL_DIR=... node scripts/test-search.mjs --proxy http://127.0.0.1:7897
import { pathToFileURL } from 'node:url'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const moduleUrl = pathToFileURL(join(root, 'lib', 'web-search.js')).href
const mod = await import(moduleUrl)

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`)
  return index >= 0 && args[index + 1] !== undefined ? args[index + 1] : fallback
}

const backend = option('backend', 'bing')
const proxy = option('proxy', process.env.CRAFT_PROXY ?? '')
const query = option('query', 'DeepSeek Harness agent preset')

let registered
const ctx = {
  effect(register) { register() },
  web: { registerSearchProvider(provider) { registered = provider; return () => {} } },
}
mod.apply(ctx, { backends: [backend], proxy, timeoutMs: 20000, cacheTtlMs: 0 })
if (!registered) {
  console.error('provider did not register')
  process.exit(1)
}

console.log(`provider id=${registered.id} title=${registered.title} backend=${backend} proxy=${proxy || '(direct)'}`)
console.log(`query: ${query}`)
const started = Date.now()
const result = await registered.search({ query, maxResults: 5 })
console.log(`sources: ${result.sources.length} (${Date.now() - started}ms)`)
for (const source of result.sources) {
  console.log(`- ${source.title ?? '(no title)'}`)
  console.log(`  ${source.url}`)
  if (source.snippet) console.log(`  ${source.snippet.slice(0, 140)}`)
}
if (result.sources.length === 0) {
  console.error('no sources returned')
  process.exit(2)
}
