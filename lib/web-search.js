/**
 * Craft web search provider: a keyless `ctx.web` search backend for DeepSeek Harness.
 *
 * It registers one search provider (`craft`) that dsh-tool-web's `web_search` tool calls through
 * `ctx.web.search()`. The model-facing contract (queries array, sources, citation guidance,
 * untrusted-content framing) stays owned by dsh-tool-web; this module only retrieves and
 * normalizes sources.
 *
 * Backends, tried in order until one returns sources:
 * - `bing`   — Bing RSS (`?format=rss`), falling back to Bing result HTML; no API key; direct
 *              access works from mainland China, optional proxy supported.
 * - `brave`  — Brave Search API (`BRAVE_API_KEY`); higher quality, needs a key and network access.
 * - `searx`  — a self-hosted SearXNG instance's JSON API (`searxBaseURL`).
 *
 * Transport: uses undici from the running DSH installation when available, so an HTTP proxy can
 * be used even when DSH was started without proxy environment variables. Without undici it falls
 * back to the platform `fetch` (direct only).
 *
 * @module dsh-craft/web-search
 */

import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

/** Cordis plugin name used by loader diagnostics. */
export const name = 'craft-web-search'

/** The web seam this provider registers into. */
export const inject = ['web']

/** Registry id of the provider; pin it with `web.searchProvider`. */
export const PROVIDER_ID = 'craft'

/** Backends this module implements. */
export const KNOWN_BACKENDS = ['bing', 'brave', 'searx']

const DEFAULT_TIMEOUT_MS = 15_000
const DEFAULT_CACHE_TTL_MS = 300_000
const DEFAULT_MAX_SNIPPET_CHARS = 800
const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) '
  + 'Chrome/124.0 Safari/537.36 dsh-craft/0.1'
const DEFAULT_BING_BASE = 'https://cn.bing.com/search'
const MAX_REDIRECTS = 3
const MAX_CACHE_ENTRIES = 200
const MAX_RESULTS_LIMIT = 50

/** Resolve an option object with defaults; throws on values the provider cannot honor. */
function resolveConfig(raw) {
  const input = raw !== null && typeof raw === 'object' ? raw : {}
  const backends = input.backends === undefined ? ['bing'] : input.backends
  if (!Array.isArray(backends) || backends.length === 0) {
    throw new Error('craft-web-search: backends must be a non-empty array')
  }
  for (const backend of backends) {
    if (!KNOWN_BACKENDS.includes(backend)) {
      throw new Error(
        `craft-web-search: unknown backend "${String(backend)}" (known: ${KNOWN_BACKENDS.join(', ')})`,
      )
    }
  }
  const timeoutMs = numberOption('timeoutMs', input.timeoutMs, DEFAULT_TIMEOUT_MS, 1)
  const cacheTtlMs = numberOption('cacheTtlMs', input.cacheTtlMs, DEFAULT_CACHE_TTL_MS, 0)
  const maxSnippetChars = numberOption(
    'maxSnippetChars', input.maxSnippetChars, DEFAULT_MAX_SNIPPET_CHARS, 20,
  )
  const proxy = typeof input.proxy === 'string' ? input.proxy.trim() : ''
  if (proxy !== '') {
    let parsed
    try {
      parsed = new URL(proxy)
    } catch {
      throw new Error('craft-web-search: proxy must be a valid URL, e.g. http://127.0.0.1:7890')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('craft-web-search: proxy must use http: or https:')
    }
  }
  const searxBaseURL = typeof input.searxBaseURL === 'string' ? input.searxBaseURL.trim() : ''
  if (backends.includes('searx') && searxBaseURL === '') {
    throw new Error('craft-web-search: the searx backend needs searxBaseURL')
  }
  return {
    backends: [...new Set(backends)],
    timeoutMs,
    cacheTtlMs,
    maxSnippetChars,
    proxy,
    bingBaseURL: typeof input.bingBaseURL === 'string' && input.bingBaseURL.trim() !== ''
      ? input.bingBaseURL.trim()
      : DEFAULT_BING_BASE,
    searxBaseURL,
    braveApiKeyEnv: typeof input.braveApiKeyEnv === 'string' && input.braveApiKeyEnv.trim() !== ''
      ? input.braveApiKeyEnv.trim()
      : 'BRAVE_API_KEY',
    userAgent: typeof input.userAgent === 'string' && input.userAgent.trim() !== ''
      ? input.userAgent.trim()
      : DEFAULT_USER_AGENT,
  }
}

function numberOption(name, value, fallback, min) {
  if (value === undefined) return fallback
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min) {
    throw new Error(`craft-web-search: ${name} must be a finite number >= ${min}`)
  }
  return value
}

/** Proxy URL from configuration or the standard proxy environment variables. */
function resolveProxy(config) {
  if (config.proxy !== '') return config.proxy
  for (const key of ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy']) {
    const value = process.env[key]
    if (typeof value === 'string' && value.trim() !== '') return value.trim()
  }
  return ''
}

// ── transport ──────────────────────────────────────────────────────────────────

let undiciModule

/**
 * Load undici from the profile first, then from the running DSH installation.
 * The installation copy lets a plugin running outside app.asar use the same HTTP stack, including
 * ProxyAgent, as the harness itself. When neither location is reachable the platform fetch is used,
 * which still honors a proxy already installed by DSH at startup.
 */
function loadUndici() {
  if (undiciModule !== undefined) return undiciModule
  try {
    undiciModule = createRequire(import.meta.url)('undici')
    return undiciModule
  } catch {
    // Not a profile dependency; fall through to the installation copies.
  }
  const candidates = []
  const installDir = process.env.DSH_INSTALL_DIR
  if (typeof installDir === 'string' && installDir !== '') {
    candidates.push(join(dirname(dirname(installDir)), 'undici'))
  }
  const resourcesPath = process.resourcesPath
  if (typeof resourcesPath === 'string' && resourcesPath !== '') {
    candidates.push(join(resourcesPath, 'app.asar', 'dsh', 'node_modules', 'undici'))
  }
  for (const candidate of candidates) {
    try {
      undiciModule = createRequire(join(candidate, 'package.json'))(candidate)
      return undiciModule
    } catch {
      // Try the next candidate.
    }
  }
  undiciModule = null
  return null
}

const proxyAgents = new Map()

function proxyAgentFor(proxyUrl) {
  const undici = loadUndici()
  if (!undici || typeof undici.ProxyAgent !== 'function') {
    throw new Error(
      'craft-web-search: a proxy is configured but undici is unavailable; '
      + 'start DSH with HTTPS_PROXY set or remove the proxy option',
    )
  }
  const cached = proxyAgents.get(proxyUrl)
  if (cached !== undefined) return cached
  const agent = new undici.ProxyAgent({ uri: proxyUrl })
  proxyAgents.set(proxyUrl, agent)
  return agent
}

/** One HTTP GET with timeout, manual redirects, and optional proxy. Returns decoded text. */
async function httpGet(url, config, extraHeaders = {}, signal) {
  const undici = loadUndici()
  const doFetch = undici !== null && typeof undici.fetch === 'function'
    ? undici.fetch
    : globalThis.fetch
  if (typeof doFetch !== 'function') {
    throw new Error('craft-web-search: no fetch implementation is available')
  }
  const proxy = resolveProxy(config)
  const dispatcher = proxy === '' ? undefined : proxyAgentFor(proxy)
  const headers = {
    'user-agent': config.userAgent,
    accept: 'application/rss+xml, application/xml;q=0.9, text/html;q=0.8, */*;q=0.5',
    'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
    ...extraHeaders,
  }

  let current = url
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const timeoutSignal = AbortSignal.timeout(config.timeoutMs)
    const combined = signal === undefined
      ? timeoutSignal
      : AbortSignal.any([signal, timeoutSignal])
    let response
    try {
      response = await doFetch(current, {
        method: 'GET',
        redirect: 'manual',
        headers,
        signal: combined,
        ...(dispatcher === undefined ? {} : { dispatcher }),
      })
    } catch (error) {
      if (combined.aborted) throw new Error(`timeout after ${config.timeoutMs}ms: ${current}`)
      throw new Error(`request failed: ${describeError(error)}`)
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      await discardBody(response)
      if (location === null || location === '') throw new Error(`HTTP ${response.status} without Location: ${current}`)
      const next = new URL(location, current)
      if (next.protocol !== 'http:' && next.protocol !== 'https:') {
        throw new Error(`redirect to unsupported protocol: ${next.protocol}`)
      }
      current = next.toString()
      continue
    }

    if (response.status < 200 || response.status >= 300) {
      await discardBody(response)
      throw new Error(`HTTP ${response.status}: ${current}`)
    }
    return { url: current, body: await response.text() }
  }
  throw new Error(`too many redirects: ${url}`)
}

async function discardBody(response) {
  try {
    await response.body?.cancel()
  } catch {
    // A body that cannot be cancelled is still being abandoned; nothing to report.
  }
}

function describeError(error) {
  if (error instanceof Error) {
    const cause = error.cause
    if (cause instanceof Error && cause.message !== '') return `${error.message} (${cause.message})`
    return error.message
  }
  return String(error)
}

// ── text helpers ──────────────────────────────────────────────────────────────

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ensp: ' ', emsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', middot: '·',
}

/** Decode the HTML/XML entities search engines actually emit. */
function decodeEntities(text) {
  if (text === '') return ''
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (match, entity) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16)
      return Number.isFinite(code) ? String.fromCodePoint(clampCodePoint(code)) : match
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(clampCodePoint(code)) : match
    }
    const named = NAMED_ENTITIES[entity]
    return named === undefined ? match : named
  })
}

function clampCodePoint(code) {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return 0xfffd
  return code
}

/** Strip tags and markers from a snippet, then collapse whitespace. */
function plainText(raw) {
  const withoutCdata = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  const withoutTags = withoutCdata.replace(/<[^>]*>/g, ' ')
  return decodeEntities(withoutTags).replace(/\s+/g, ' ').trim()
}

function clip(text, limit) {
  if (text.length <= limit) return text
  return `${text.slice(0, Math.max(0, limit - 1)).trimEnd()}…`
}

function firstTag(block, tagName) {
  const match = block.match(new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)</${tagName}>`, 'i'))
  return match === null ? '' : match[1]
}

function toIsoDate(raw) {
  const value = plainText(raw)
  if (value === '') return undefined
  const time = Date.parse(value.replace(/^[^,]*,\s*/, ''))
  return Number.isNaN(time) ? undefined : new Date(time).toISOString()
}

function clampResults(requested) {
  if (typeof requested !== 'number' || !Number.isFinite(requested)) return 10
  return Math.min(Math.max(Math.trunc(requested), 1), MAX_RESULTS_LIMIT)
}

// ── backends ──────────────────────────────────────────────────────────────────

async function searchBing(query, config, maxResults, signal) {
  const count = Math.max(maxResults, 10)
  const rssUrl = `${config.bingBaseURL}?q=${encodeURIComponent(query)}&format=rss&count=${count}`
  const rss = await httpGet(rssUrl, config, {}, signal)
  const fromRss = parseBingRss(rss.body, config, maxResults)
  if (fromRss.length > 0) return fromRss
  const htmlUrl = `${config.bingBaseURL}?q=${encodeURIComponent(query)}&count=${count}`
  const html = await httpGet(htmlUrl, config, {}, signal)
  return parseBingHtml(html.body, config, maxResults)
}

function parseBingRss(body, config, maxResults) {
  const sources = []
  const items = body.match(/<item>[\s\S]*?<\/item>/gi) ?? []
  for (const item of items) {
    const url = plainText(firstTag(item, 'link'))
    if (url === '') continue
    sources.push({
      url,
      title: plainText(firstTag(item, 'title')),
      snippet: clip(plainText(firstTag(item, 'description')), config.maxSnippetChars),
      publishedAt: toIsoDate(firstTag(item, 'pubDate')),
    })
    if (sources.length >= maxResults) break
  }
  return sources
}

function parseBingHtml(body, config, maxResults) {
  const sources = []
  const blocks = body.match(/<li class="b_algo"[\s\S]*?<\/li>/gi) ?? []
  for (const block of blocks) {
    const link = block.match(/<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i)
    if (link === null) continue
    const url = decodeBingRedirect(decodeEntities(link[1]))
    if (url === '') continue
    const snippetBlock = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i)
    sources.push({
      url,
      title: plainText(link[2]),
      snippet: snippetBlock === null
        ? undefined
        : clip(plainText(snippetBlock[1]), config.maxSnippetChars),
    })
    if (sources.length >= maxResults) break
  }
  return sources.map(stripUndefined)
}

/** Bing sometimes wraps results in `/ck/a?...&u=a1<base64url>`; restore the target URL. */
function decodeBingRedirect(raw) {
  try {
    const parsed = new URL(raw)
    if (!/(^|\.)bing\.com$/i.test(parsed.hostname) || !parsed.pathname.startsWith('/ck/a')) return raw
    const u = parsed.searchParams.get('u')
    if (u === null || !u.startsWith('a1')) return raw
    const base64 = u.slice(2).replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
    const decoded = Buffer.from(padded, 'base64').toString('utf8')
    return /^https?:\/\//i.test(decoded) ? decoded : raw
  } catch {
    return raw
  }
}

async function searchBrave(query, config, maxResults, signal) {
  const apiKey = process.env[config.braveApiKeyEnv]
  if (typeof apiKey !== 'string' || apiKey === '') {
    throw new Error(`missing ${config.braveApiKeyEnv}`)
  }
  const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${maxResults}`
  const page = await httpGet(url, config, {
    accept: 'application/json',
    'x-subscription-token': apiKey,
  }, signal)
  const parsed = JSON.parse(page.body)
  const rows = parsed?.web?.results
  if (!Array.isArray(rows)) return []
  return rows.slice(0, maxResults).map(row => stripUndefined({
    url: typeof row.url === 'string' ? row.url : '',
    title: plainText(String(row.title ?? '')),
    snippet: clip(plainText(String(row.description ?? '')), config.maxSnippetChars),
  })).filter(source => source.url !== '')
}

async function searchSearx(query, config, maxResults, signal) {
  const base = config.searxBaseURL.replace(/\/+$/, '')
  const url = `${base}/search?q=${encodeURIComponent(query)}&format=json`
  const page = await httpGet(url, config, { accept: 'application/json' }, signal)
  let parsed
  try {
    parsed = JSON.parse(page.body)
  } catch {
    throw new Error('SearXNG returned a non-JSON response (the instance may block API access)')
  }
  const rows = parsed?.results
  if (!Array.isArray(rows)) return []
  return rows.slice(0, maxResults).map(row => stripUndefined({
    url: typeof row.url === 'string' ? row.url : '',
    title: plainText(String(row.title ?? '')),
    snippet: clip(plainText(String(row.content ?? '')), config.maxSnippetChars),
    publishedAt: typeof row.publishedDate === 'string' ? toIsoDate(row.publishedDate) : undefined,
  })).filter(source => source.url !== '')
}

function stripUndefined(source) {
  const out = { url: source.url }
  if (source.title !== undefined && source.title !== '') out.title = source.title
  if (source.snippet !== undefined && source.snippet !== '') out.snippet = source.snippet
  if (source.publishedAt !== undefined) out.publishedAt = source.publishedAt
  return out
}

const BACKEND_RUNNERS = {
  bing: searchBing,
  brave: searchBrave,
  searx: searchSearx,
}

// ── provider ──────────────────────────────────────────────────────────────────

/** Build the `WebSearchProvider` object registered into `ctx.web`. */
export function createProvider(config) {
  const cache = new Map()

  function cacheGet(key) {
    if (config.cacheTtlMs === 0) return undefined
    const hit = cache.get(key)
    if (hit === undefined) return undefined
    if (hit.expiresAt <= Date.now()) {
      cache.delete(key)
      return undefined
    }
    return hit.sources
  }

  function cacheSet(key, sources) {
    if (config.cacheTtlMs === 0 || sources.length === 0) return
    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value
      if (oldest !== undefined) cache.delete(oldest)
    }
    cache.set(key, { expiresAt: Date.now() + config.cacheTtlMs, sources })
  }

  return {
    id: PROVIDER_ID,
    title: 'Craft Search (Bing)',
    description: {
      en: 'Keyless search through Bing RSS (direct access works without a proxy) with optional Brave API or SearXNG backends.',
      zh: '无需 API Key 的搜索：默认走 Bing RSS（无需代理即可直连），可选 Brave API 或 SearXNG 后端。',
    },
    available() {
      return true
    },
    async search(request, signal) {
      const query = typeof request?.query === 'string' ? request.query.trim() : ''
      if (query === '') throw new Error('craft-web-search: query must be a non-empty string')
      const maxResults = clampResults(request?.maxResults)

      const cacheKey = `${maxResults}\u0000${query}`
      const cached = cacheGet(cacheKey)
      if (cached !== undefined) {
        return { sources: cached, truncated: false }
      }

      const attempts = []
      let anyBackendSucceeded = false
      for (const backend of config.backends) {
        const run = BACKEND_RUNNERS[backend]
        try {
          const found = await run(query, config, maxResults, signal)
          anyBackendSucceeded = true
          const deduped = dedupe(found).slice(0, maxResults)
          if (deduped.length > 0) {
            cacheSet(cacheKey, deduped)
            return { sources: deduped, truncated: found.length > deduped.length }
          }
          attempts.push(`${backend}: no results`)
        } catch (error) {
          if (signal?.aborted === true) throw error
          attempts.push(`${backend}: ${describeError(error)}`)
        }
      }

      if (anyBackendSucceeded) return { sources: [], truncated: false }
      throw new Error(`craft-web-search: all backends failed (${attempts.join('; ')})`)
    },
  }
}

function dedupe(sources) {
  const seen = new Set()
  const out = []
  for (const source of sources) {
    const key = source.url.replace(/#.*$/, '').replace(/\/+$/, '')
    if (seen.has(key)) continue
    seen.add(key)
    out.push(source)
  }
  return out
}

/** Register the provider. `ctx.effect` ties the registration to this plugin's lifetime. */
export function apply(ctx, rawConfig) {
  const config = resolveConfig(rawConfig)
  const provider = createProvider(config)
  ctx.effect(() => ctx.web.registerSearchProvider(provider))
}
