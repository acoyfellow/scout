import { LAYER_CATALOG } from "../../packages/scout/src/layers/catalog.ts"
import { renderAutoScoutScript, type ScoutWorkerOptions } from "../../packages/scout/src/worker.ts"
import { reportToCosm } from "./cosmCard.ts"
import { renderBadgeSvg, renderReportHtml } from "./reportPage.ts"
import { PUBLIC_REPORT_SCHEMA_VERSION, runPublicBrowserScan, type PublicScanReport } from "./scanner.ts"
import { isValidSlug, normalizeIpRateKey, parsePublicScanUrl, resolveAndValidateHost } from "./urlGuard.ts"

export const SCOUT_WORKER_VERSION = "0.1.0"
const PUBLIC_ORIGIN = "https://scout.customer0.dev"

export interface R2ObjectLike {
  readonly body: ReadableStream
  readonly text: () => Promise<string>
  readonly json: <T = unknown>() => Promise<T>
}

export interface R2BucketLike {
  readonly get: (key: string) => Promise<R2ObjectLike | null>
  readonly put: (
    key: string,
    value: string | Uint8Array | ArrayBuffer,
    opts?: { readonly httpMetadata?: { readonly contentType?: string } }
  ) => Promise<void>
}

export interface RateLimitLike {
  readonly limit: (opts: { readonly key: string }) => Promise<{ readonly success: boolean }>
}

export interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>
  }
  BROWSER?: unknown
  REPORTS?: R2BucketLike
  SCAN_RATE_LIMITER?: RateLimitLike
  GLOBAL_SCAN_LIMITER?: RateLimitLike
}

export interface InternalScanOptions {
  readonly refresh?: boolean
  readonly bypassCache?: boolean
  readonly persist?: boolean
  readonly headers?: Readonly<Record<string, string>>
  readonly origin?: string
}

export interface InternalScanResult {
  readonly ok: true
  readonly slug: string
  readonly url: string
  readonly cached: boolean
  readonly reportUrl: string
  readonly shotUrl: string
  readonly badgeUrl: string
  readonly report: PublicScanReport
}

export interface InternalScanError {
  readonly ok: false
  readonly status: number
  readonly error: string
}

export type SensorScriptOptions = Pick<
  ScoutWorkerOptions,
  "appName" | "previewRef" | "gitSha" | "mode" | "reportUrl" | "allowMutations"
>

const ABOMINATION_ORDERS = [
  { id: "rel-101", name: "edge-router-v4", region: "iad", status: "live", costCents: 4900 },
  { id: "rel-102", name: "billing-ledger", region: "fra", status: "queued", costCents: 8900 },
  { id: "rel-103", name: "auth-gateway", region: "sjc", status: "failed", costCents: 3500 },
  { id: "rel-104", name: "media-transcoder", region: "nrt", status: "queued", costCents: 6400 }
]

const CATALOG = [
  { id: "edge-logs", name: "Edge Log Push", tag: "pro", priceCents: 1500 },
  { id: "audit-trail", name: "Audit Trail", tag: "security", priceCents: 2000 },
  { id: "sso-saml", name: "SAML SSO", tag: "security", priceCents: 2500 },
  { id: "priority-builds", name: "Priority Build Queue", tag: "pro", priceCents: 1900 }
]

const DOCUMENT_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self' https://cloudflareinsights.com; worker-src 'self' blob:; object-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'self'"

const REPORT_CSP =
  "default-src 'none'; script-src 'unsafe-inline' https://static.cloudflareinsights.com; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; connect-src 'self' https://cloudflareinsights.com; object-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"

const BADGE_CSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox"

const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()"
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000
const REFRESH_COOLDOWN_MS = 15 * 60 * 1000

const decodeValidatedSlug = (raw: string): string | null => {
  let decoded: string
  try {
    decoded = decodeURIComponent(raw).replace(/\/+$/, "")
  } catch {
    return null
  }
  return isValidSlug(decoded) ? decoded : null
}

const checkScanRateLimits = async (
  request: Request,
  url: URL,
  env: Env
): Promise<{ readonly ok: true } | { readonly ok: false; readonly status: number; readonly error: string }> => {
  const isLocal = url.hostname === "127.0.0.1" || url.hostname === "localhost"
  const rawIp = request.headers.get("cf-connecting-ip")?.trim()
  if (!rawIp && !isLocal) {
    return { ok: false, status: 400, error: "Client IP header is required for live scans." }
  }
  const rateKey = normalizeIpRateKey(rawIp || "127.0.0.1")
  if (env.SCAN_RATE_LIMITER) {
    const perIp = await env.SCAN_RATE_LIMITER.limit({ key: rateKey })
    if (!perIp.success) {
      return {
        ok: false,
        status: 429,
        error: "Rate limit reached (8 fresh scans per minute). Cached reports remain unlimited."
      }
    }
  }
  if (env.GLOBAL_SCAN_LIMITER) {
    const globalRes = await env.GLOBAL_SCAN_LIMITER.limit({ key: "global" })
    if (!globalRes.success) {
      return {
        ok: false,
        status: 429,
        error: "Scanner is temporarily busy. Please try again in a minute."
      }
    }
  }
  return { ok: true }
}

const buildScanResponse = (
  report: PublicScanReport,
  origin: string,
  cached: boolean,
  cooldownRemainingSec = 0
) =>
  Response.json(
    {
      slug: report.slug,
      url: report.url,
      cached,
      cooldownRemainingSec,
      reportUrl: `${origin}/r/${encodeURIComponent(report.slug)}`,
      shotUrl: `${origin}/r/${encodeURIComponent(report.slug)}/shot.jpg`,
      badgeUrl: `${origin}/badge/${encodeURIComponent(report.slug)}.svg`,
      report
    },
    { headers: SECURITY_HEADERS }
  )

const escapeHtml404 = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

const renderNotFoundHtml = (pathname: string): string => `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>404 — Page not found · scout</title>
<meta name="robots" content="noindex" />
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#141414" />
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#fbfef9" />
<script>(()=>{try{const t=localStorage.getItem("scout-theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch{}})()</script>
<link rel="icon" href="/brand/scout-favicon.svg" type="image/svg+xml" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500&display=swap" rel="stylesheet" />
<style>
  :root { --bg:#141414; --surface:#1e1e1e; --border:rgba(255,255,255,0.12); --ink:#fbfef9; --muted:#a3a3a3; --outlier:#c2410c; }
  @media (prefers-color-scheme: light) { :root:not([data-theme="dark"]) { --bg:#fbfef9; --surface:#f2f4ef; --border:rgba(20,20,20,0.12); --ink:#141414; --muted:#525252; } }
  :root[data-theme="light"] { --bg:#fbfef9; --surface:#f2f4ef; --border:rgba(20,20,20,0.12); --ink:#141414; --muted:#525252; }
  * { box-sizing:border-box; }
  body { margin:0; min-height:100vh; display:grid; place-items:center; padding:24px; background:var(--bg); color:var(--ink); font-family:"DM Sans",-apple-system,BlinkMacSystemFont,system-ui,sans-serif; }
  main { max-width:520px; width:100%; border:1px solid var(--border); background:var(--surface); border-radius:16px; padding:32px; }
  .top { display:flex; align-items:center; gap:10px; font-weight:500; font-size:15px; margin-bottom:24px; color:var(--ink); text-decoration:none; }
  .code { font-size:13px; color:var(--muted); margin-bottom:8px; font-variant-numeric:tabular-nums; }
  h1 { margin:0 0 10px; font-size:28px; font-weight:500; letter-spacing:-0.025em; }
  p { margin:0 0 22px; color:var(--muted); font-size:15px; line-height:1.6; word-break:break-word; }
  code { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:13px; color:var(--ink); }
  .actions { display:flex; flex-wrap:wrap; gap:10px; }
  .btn { display:inline-flex; align-items:center; min-height:38px; padding:0 16px; border-radius:999px; font-size:14px; font-weight:500; text-decoration:none; }
  .btn-primary { background:var(--outlier); color:#fbfef9; }
  .btn-secondary { border:1px solid var(--border); color:var(--ink); }
</style>
</head>
<body>
  <main>
    <a class="top" href="/">
      <svg viewBox="0 0 240 240" width="24" height="24" aria-hidden="true">
        <g fill="currentColor">
          <rect x="38" y="38" width="44" height="44" rx="10" opacity="0.22"/><rect x="98" y="38" width="44" height="44" rx="10" opacity="0.22"/>
          <rect x="38" y="98" width="44" height="44" rx="10" opacity="0.22"/><rect x="98" y="98" width="44" height="44" rx="10" opacity="0.22"/><rect x="158" y="98" width="44" height="44" rx="10" opacity="0.22"/>
          <rect x="38" y="158" width="44" height="44" rx="10" opacity="0.22"/><rect x="98" y="158" width="44" height="44" rx="10" opacity="0.22"/><rect x="158" y="158" width="44" height="44" rx="10" opacity="0.22"/>
        </g>
        <rect x="168" y="28" width="44" height="44" rx="10" fill="#c2410c"/>
      </svg>
      <span>scout</span>
    </a>
    <div class="code">HTTP 404</div>
    <h1>Page not found.</h1>
    <p>No route exists at <code>${escapeHtml404(pathname)}</code>.</p>
    <div class="actions">
      <a class="btn btn-primary" href="/">Back to scanner</a>
      <a class="btn btn-secondary" href="/docs">Read docs</a>
    </div>
  </main>
</body>
</html>`

const notFoundResponse = (pathname: string) =>
  new Response(renderNotFoundHtml(pathname), {
    status: 404,
    headers: {
      ...SECURITY_HEADERS,
      "content-security-policy": REPORT_CSP,
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-cache"
    }
  })

const withHeaders = (res: Response, extra: Record<string, string> = {}) => {
  const headers = new Headers(res.headers)
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v)
  for (const [k, v] of Object.entries(extra)) headers.set(k, v)
  return new Response(res.body, { status: res.status, headers })
}

export const getScoutVersion = () => ({
  version: SCOUT_WORKER_VERSION,
  schemaVersion: PUBLIC_REPORT_SCHEMA_VERSION,
  layerCount: LAYER_CATALOG.length,
  layers: LAYER_CATALOG.map((l) => l.id)
})

export const getSensorScript = (opts: SensorScriptOptions = {}): string =>
  renderAutoScoutScript({
    appName: opts.appName ?? "preview-app",
    ...(opts.previewRef !== undefined ? { previewRef: opts.previewRef } : {}),
    ...(opts.gitSha !== undefined ? { gitSha: opts.gitSha } : {}),
    ...(opts.mode !== undefined ? { mode: opts.mode } : {}),
    ...(opts.reportUrl !== undefined ? { reportUrl: opts.reportUrl } : {}),
    ...(opts.allowMutations !== undefined ? { allowMutations: opts.allowMutations } : {})
  })

export const runInternalScan = async (
  env: Env,
  rawUrl: string,
  opts: InternalScanOptions = {}
): Promise<InternalScanResult | InternalScanError> => {
  const parsed = parsePublicScanUrl(rawUrl)
  if (!parsed.ok) {
    return { ok: false, status: 400, error: parsed.reason }
  }

  const origin = opts.origin ?? PUBLIC_ORIGIN
  const reportKey = `reports/${parsed.slug}.json`

  if (!opts.bypassCache && !opts.refresh && env.REPORTS) {
    const cachedObj = await env.REPORTS.get(reportKey).catch(() => null)
    if (cachedObj) {
      const cached = await cachedObj.json<PublicScanReport>().catch(() => null)
      if (
        cached &&
        cached.schemaVersion === PUBLIC_REPORT_SCHEMA_VERSION &&
        cached.url === parsed.url &&
        Array.isArray(cached.layers) &&
        Date.now() - Date.parse(cached.scannedAt) < CACHE_TTL_MS
      ) {
        return {
          ok: true,
          slug: cached.slug,
          url: cached.url,
          cached: true,
          reportUrl: `${origin}/r/${encodeURIComponent(cached.slug)}`,
          shotUrl: `${origin}/r/${encodeURIComponent(cached.slug)}/shot.jpg`,
          badgeUrl: `${origin}/badge/${encodeURIComponent(cached.slug)}.svg`,
          report: cached
        }
      }
    }
  }

  if (!env.BROWSER) {
    return { ok: false, status: 503, error: "Browser Rendering binding not configured." }
  }

  const dns = await resolveAndValidateHost(parsed.host)
  if (!dns.ok) {
    return { ok: false, status: 400, error: dns.reason }
  }

  try {
    const { report, screenshot } = await runPublicBrowserScan(
      env.BROWSER,
      parsed,
      opts.headers ? { extraHeaders: opts.headers } : undefined
    )
    if (opts.persist !== false && !opts.bypassCache && env.REPORTS) {
      const atomicShotKey = `shots/${parsed.slug}/${report.scanId}.jpg`
      await env.REPORTS.put(atomicShotKey, screenshot, {
        httpMetadata: { contentType: "image/jpeg" }
      })
      await env.REPORTS.put(reportKey, JSON.stringify(report), {
        httpMetadata: { contentType: "application/json; charset=utf-8" }
      })
    }
    return {
      ok: true,
      slug: report.slug,
      url: report.url,
      cached: false,
      reportUrl: `${origin}/r/${encodeURIComponent(report.slug)}`,
      shotUrl: `${origin}/r/${encodeURIComponent(report.slug)}/shot.jpg`,
      badgeUrl: `${origin}/badge/${encodeURIComponent(report.slug)}.svg`,
      report
    }
  } catch (err) {
    console.error("internal scan error", parsed.slug, err instanceof Error ? err.message : String(err))
    return {
      ok: false,
      status: 502,
      error: "Unable to complete scan for this URL right now."
    }
  }
}

export const handleFetch = async (request: Request, env: Env): Promise<Response> => {
  const url = new URL(request.url)

  if (url.pathname === "/health") {
    return Response.json({ ok: true, service: "scout", ...getScoutVersion() }, { headers: SECURITY_HEADERS })
  }

  if (url.pathname === "/sensor.js") {
    const modeParam = url.searchParams.get("mode")
    const mode = modeParam === "prod" ? "prod" : "preview"
    const appName = url.searchParams.get("appName") ?? "preview-app"
    const previewRef = url.searchParams.get("previewRef") ?? undefined
    const gitSha = url.searchParams.get("gitSha") ?? undefined
    const reportUrl = url.searchParams.get("reportUrl") ?? undefined
    const script = getSensorScript({
      appName,
      mode,
      ...(previewRef !== undefined ? { previewRef } : {}),
      ...(gitSha !== undefined ? { gitSha } : {}),
      ...(reportUrl !== undefined ? { reportUrl } : {})
    })
    return new Response(script, {
      headers: {
        ...SECURITY_HEADERS,
        "content-type": "application/javascript; charset=utf-8",
        "cache-control": "public, max-age=60, stale-while-revalidate=300",
        "access-control-allow-origin": "*",
        "x-scout-version": SCOUT_WORKER_VERSION
      }
    })
  }

  if (url.pathname === "/brand") {
    return Response.redirect(new URL("/brand/", url.origin), 302)
  }

  if (url.pathname === "/api/scan" && request.method === "POST") {
    let body: { url?: string; refresh?: boolean }
    try {
      body = (await request.json()) as { url?: string; refresh?: boolean }
    } catch {
      return Response.json({ error: "Invalid JSON body." }, { status: 400, headers: SECURITY_HEADERS })
    }
    const parsed = parsePublicScanUrl(body.url ?? "")
    if (!parsed.ok) {
      return Response.json({ error: parsed.reason }, { status: 400, headers: SECURITY_HEADERS })
    }

    const reportKey = `reports/${parsed.slug}.json`

    if (env.REPORTS) {
      const cachedObj = await env.REPORTS.get(reportKey).catch(() => null)
      if (cachedObj) {
        const cached = await cachedObj.json<PublicScanReport>().catch(() => null)
        if (
          cached &&
          cached.schemaVersion === PUBLIC_REPORT_SCHEMA_VERSION &&
          cached.url === parsed.url &&
          Array.isArray(cached.layers)
        ) {
          const ageMs = Date.now() - Date.parse(cached.scannedAt)
          const canUseCache = !body.refresh ? ageMs < CACHE_TTL_MS : ageMs < REFRESH_COOLDOWN_MS
          if (canUseCache) {
            const cooldownRemainingSec =
              body.refresh && ageMs < REFRESH_COOLDOWN_MS ? Math.ceil((REFRESH_COOLDOWN_MS - ageMs) / 1000) : 0
            return buildScanResponse(cached, url.origin, true, cooldownRemainingSec)
          }
        }
      }
    }

    if (!env.BROWSER) {
      return Response.json({ error: "Browser Rendering binding not configured." }, { status: 503, headers: SECURITY_HEADERS })
    }

    const rate = await checkScanRateLimits(request, url, env)
    if (!rate.ok) {
      return Response.json({ error: rate.error }, { status: rate.status, headers: SECURITY_HEADERS })
    }

    const dns = await resolveAndValidateHost(parsed.host)
    if (!dns.ok) {
      return Response.json({ error: dns.reason }, { status: 400, headers: SECURITY_HEADERS })
    }

    try {
      const { report, screenshot } = await runPublicBrowserScan(env.BROWSER, parsed)
      if (env.REPORTS) {
        const atomicShotKey = `shots/${parsed.slug}/${report.scanId}.jpg`
        await env.REPORTS.put(atomicShotKey, screenshot, {
          httpMetadata: { contentType: "image/jpeg" }
        })
        await env.REPORTS.put(reportKey, JSON.stringify(report), {
          httpMetadata: { contentType: "application/json; charset=utf-8" }
        })
      }
      return buildScanResponse(report, url.origin, false)
    } catch (err) {
      console.error("public scan error", parsed.slug, err instanceof Error ? err.message : String(err))
      return Response.json(
        { error: "Unable to complete scan for this URL right now. Please check that the site is publicly reachable and try again." },
        { status: 502, headers: SECURITY_HEADERS }
      )
    }
  }

  if (url.pathname.startsWith("/api/report/")) {
    const slug = decodeValidatedSlug(url.pathname.slice("/api/report/".length))
    if (!slug) {
      return Response.json({ error: "Invalid report slug." }, { status: 400, headers: SECURITY_HEADERS })
    }
    const obj = env.REPORTS ? await env.REPORTS.get(`reports/${slug}.json`).catch(() => null) : null
    if (!obj) {
      return Response.json({ error: "Report not found." }, { status: 404, headers: SECURITY_HEADERS })
    }
    return new Response(obj.body, {
      headers: {
        ...SECURITY_HEADERS,
        "content-type": "application/json; charset=utf-8",
        "cache-control": "public, max-age=300"
      }
    })
  }

  if (url.pathname.startsWith("/badge/") && url.pathname.endsWith(".svg")) {
    const slug = decodeValidatedSlug(url.pathname.slice("/badge/".length, -4))
    if (!slug) {
      return Response.json({ error: "Invalid badge slug." }, { status: 400, headers: SECURITY_HEADERS })
    }
    const obj = env.REPORTS ? await env.REPORTS.get(`reports/${slug}.json`).catch(() => null) : null
    const report = obj ? await obj.json<PublicScanReport>().catch(() => null) : null
    return new Response(renderBadgeSvg(report), {
      headers: {
        ...SECURITY_HEADERS,
        "content-security-policy": BADGE_CSP,
        "content-type": "image/svg+xml; charset=utf-8",
        "cache-control": "public, max-age=300"
      }
    })
  }

  if (url.pathname.startsWith("/r/")) {
    const rest = url.pathname.slice("/r/".length)
    if (rest.endsWith("/audit.cosm")) {
      const slug = decodeValidatedSlug(rest.slice(0, -"/audit.cosm".length))
      if (!slug) return new Response("Invalid slug", { status: 400, headers: SECURITY_HEADERS })
      if (!env.REPORTS) return new Response("Reports storage not configured", { status: 503, headers: SECURITY_HEADERS })
      const obj = await env.REPORTS.get(`reports/${slug}.json`)
      if (!obj) return new Response("Report not found", { status: 404, headers: SECURITY_HEADERS })
      const report = await obj.json<PublicScanReport>()
      return new Response(reportToCosm(report, url.origin, slug), {
        status: 200,
        headers: {
          ...SECURITY_HEADERS,
          "content-type": "text/plain; charset=utf-8",
          "access-control-allow-origin": "*",
          "cache-control": "public, max-age=60"
        }
      })
    }

    if (rest.endsWith("/shot.jpg")) {
      const slug = decodeValidatedSlug(rest.slice(0, -"/shot.jpg".length))
      if (!slug) {
        return new Response("Invalid report slug", { status: 400, headers: SECURITY_HEADERS })
      }
      let obj: R2ObjectLike | null = null
      if (env.REPORTS) {
        const repObj = await env.REPORTS.get(`reports/${slug}.json`).catch(() => null)
        const rep = repObj ? await repObj.json<PublicScanReport>().catch(() => null) : null
        if (rep?.scanId) {
          obj = await env.REPORTS.get(`shots/${slug}/${rep.scanId}.jpg`).catch(() => null)
        }
        if (!obj) {
          obj = await env.REPORTS.get(`shots/${slug}.jpg`).catch(() => null)
        }
      }
      if (!obj) {
        return new Response("Screenshot not found", { status: 404, headers: SECURITY_HEADERS })
      }
      return new Response(obj.body, {
        headers: {
          ...SECURITY_HEADERS,
          "content-type": "image/jpeg",
          "cache-control": "public, max-age=86400"
        }
      })
    }

    const slug = decodeValidatedSlug(rest)
    if (!slug) {
      return new Response("Invalid report slug", { status: 400, headers: SECURITY_HEADERS })
    }
    const obj = env.REPORTS ? await env.REPORTS.get(`reports/${slug}.json`).catch(() => null) : null
    if (!obj) {
      return Response.redirect(new URL("/", url.origin), 302)
    }
    const report = await obj.json<PublicScanReport>()
    return new Response(renderReportHtml(report, url.origin), {
      headers: {
        ...SECURITY_HEADERS,
        "content-security-policy": REPORT_CSP,
        "content-type": "text/html; charset=utf-8",
        "cache-control": "public, max-age=300"
      }
    })
  }

  if (url.pathname === "/" || url.pathname === "/index.html") {
    const base = await env.ASSETS.fetch(request)
    return withHeaders(base, {
      "content-security-policy": DOCUMENT_CSP,
      "cache-control": "no-cache"
    })
  }

  if (url.pathname === "/abomination" || url.pathname === "/abomination/") {
    const assetRes = await env.ASSETS.fetch(new Request(new URL("/abomination/", url.origin), { method: "GET" }))
    return withHeaders(assetRes, {
      "content-security-policy": DOCUMENT_CSP,
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-cache"
    })
  }

  if (url.pathname === "/falsify" || url.pathname === "/falsify/") {
    const assetRes = await env.ASSETS.fetch(new Request(new URL("/falsify/", url.origin), { method: "GET" }))
    return withHeaders(assetRes, {
      "content-security-policy": DOCUMENT_CSP,
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-cache"
    })
  }

  if (url.pathname === "/api/abomination/orders") {
    const status = url.searchParams.get("status") ?? "all"
    const q = (url.searchParams.get("q") ?? "").toLowerCase()
    const sort = url.searchParams.get("sort") ?? "cost"
    let items = ABOMINATION_ORDERS.filter(
      (item) => (status === "all" || item.status === status) && (!q || item.name.toLowerCase().includes(q))
    )
    items = [...items].sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : b.costCents - a.costCents))
    return Response.json({ items, ledgerCount: 0 }, { headers: SECURITY_HEADERS })
  }

  if (url.pathname === "/api/abomination/deploy" && request.method === "POST") {
    return Response.json({ ok: true, ledgerCount: 1 }, { headers: SECURITY_HEADERS })
  }

  if (url.pathname === "/api/abomination/rollback" && request.method === "POST") {
    return Response.json({ ok: true }, { headers: SECURITY_HEADERS })
  }

  if (url.pathname === "/api/abomination/stream") {
    const chaos = url.searchParams.get("chaos") === "1"
    const enc = new TextEncoder()
    const stream = new ReadableStream({
      start(controller) {
        let count = 0
        const max = chaos ? 65 : 3
        const intervalMs = chaos ? 28 : 900
        const pad = chaos ? "x".repeat(1200) : "ok"
        const timer = setInterval(() => {
          count += 1
          try {
            controller.enqueue(enc.encode(`data: ${JSON.stringify({ seq: count, pad })}\n\n`))
          } catch {
            clearInterval(timer)
          }
          if (count >= max) {
            clearInterval(timer)
            try {
              controller.close()
            } catch {}
          }
        }, intervalMs)
      }
    })
    return new Response(stream, {
      headers: {
        ...SECURITY_HEADERS,
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache"
      }
    })
  }

  if (url.pathname === "/docs" || url.pathname.startsWith("/docs/")) {
    const rawRest = url.pathname.replace(/^\/docs\/?/, "").replace(/\/+$/, "")
    const layerTotal = LAYER_CATALOG.length
    const docsMeta: Record<string, { title: string; desc: string; path: string; body: string }> = {
      "": {
        title: `Start Here — scout Docs (Quickstart & ${layerTotal} Verification Layers)`,
        desc: "Run a zero-install Scout sweep against any URL or PR preview, inspect ranked findings, or connect via stdio MCP and /SKILL.md.",
        path: "/docs",
        body: `<h1>Start Here — scout Docs</h1><p>Run Scout against any URL or PR preview with <code>npx github:acoyfellow/scout sweep &lt;url&gt; --inject --agent</code> or scan live at <a href="/">scout.customer0.dev</a>.</p><p><a href="/docs/layers">Next: All ${layerTotal} Layers &rarr;</a></p>`
      },
      layers: {
        title: `All ${layerTotal} Verification Layers — scout Docs`,
        desc: `Complete catalog of all ${layerTotal} built-in Scout layers across Runtime Browser (16), Frontier DST/Multi-tab (4), Formal Spock/TLA+ (1), Static Semguard (1), and Git-Diff @mutant (1).`,
        path: "/docs/layers",
        body: `<h1>All ${layerTotal} Verification Layers</h1><p>Scout composes ${layerTotal} built-in layers across 4 planes: Runtime Browser (${LAYER_CATALOG.filter((l) => l.plane === "Runtime").map((l) => l.id).join(", ")}), Frontier (state:roundtrip, meta:symmetry, dst:clock, sync:tabs), Formal (spec:spock / WASM TLA+), Static (static:semguard), and Mutation (mutate:diff).</p><p><a href="/docs">&larr; Previous: Start Here</a> · <a href="/docs/howto">Next: How-to Guides &rarr;</a></p>`
      },
      howto: {
        title: "How-to Guides — scout Docs",
        desc: "Task-oriented guides for Cloudflare Access authentication, CI PR gating, custom pluggable layers, failure capsule replay, and differential sweeps.",
        path: "/docs/howto",
        body: `<h1>How-to Guides</h1><p>Authenticate against Cloudflare Access via SCOUT_CF_ACCESS_TOKEN, run diff-live or scout ab against preview deploys, write custom layers in .scout/layers/, and replay deterministic failure capsules.</p><p><a href="/docs/layers">&larr; Previous: All ${layerTotal} Layers</a> · <a href="/docs/reference">Next: CLI &amp; MCP Reference &rarr;</a></p>`
      },
      reference: {
        title: "CLI & MCP Reference — scout Docs",
        desc: "Complete CLI flag reference for scout sweep, verify, replay, selftest, diff-live, ratchet, conform, and stdio MCP tool schemas.",
        path: "/docs/reference",
        body: "<h1>CLI &amp; MCP Reference</h1><p>Commands: sweep, verify, replay, selftest, diff-live, ratchet, bench, hunt, diff, conform, mcp, onboard.</p><p><a href=\"/docs/howto\">&larr; Previous: How-to Guides</a> · <a href=\"/docs/explanation\">Next: Architecture &amp; 4 Planes &rarr;</a></p>"
      },
      explanation: {
        title: "Architecture & 4 Planes — scout Docs",
        desc: "Why Scout combines runtime browser verification, deterministic simulation, formal Spock/TLA+ checking, static rules, and diff-scoped mutation testing.",
        path: "/docs/explanation",
        body: "<h1>Architecture &amp; 4 Planes</h1><p>Every plane catches a class of bugs the other three are blind to: runtime browser + frontier DST, formal temporal invariants, static code rules, and mutation adequacy.</p><p><a href=\"/docs/reference\">&larr; Previous: CLI &amp; MCP Reference</a></p>"
      }
    }
    const meta = docsMeta[rawRest]
    if (!meta) {
      return notFoundResponse(url.pathname)
    }
    const canonicalUrl = `https://scout.customer0.dev${meta.path}`
    const base = await env.ASSETS.fetch(new Request(new URL("/", url.origin), request))
    const html = (await base.text())
      .replace(/<title>[^<]*<\/title>/, `<title>${meta.title}</title>`)
      .replace(/<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${meta.desc}" />`)
      .replace(/<link rel="canonical" href="[^"]*"\s*\/?>/, `<link rel="canonical" href="${canonicalUrl}" />`)
      .replace(/<meta property="og:url" content="[^"]*"\s*\/?>/, `<meta property="og:url" content="${canonicalUrl}" />`)
      .replace(/<meta property="og:title" content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${meta.title}" />`)
      .replace(/<meta property="og:description" content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${meta.desc}" />`)
      .replace(
        /<noscript>[\s\S]*?<\/noscript>/,
        `<noscript><main style="max-width:760px;margin:48px auto;padding:0 20px;font-family:system-ui,sans-serif;line-height:1.6;color:#1a1614">${meta.body}</main></noscript>`
      )
    return new Response(html, {
      status: base.status,
      headers: {
        ...SECURITY_HEADERS,
        "content-security-policy": DOCUMENT_CSP,
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-cache"
      }
    })
  }

  if (url.pathname === "/manifest.webmanifest") {
    const res = await env.ASSETS.fetch(request)
    return withHeaders(res, {
      "content-type": "application/manifest+json; charset=utf-8",
      "cache-control": "public, max-age=3600"
    })
  }

  if (url.pathname === "/sw.js") {
    const res = await env.ASSETS.fetch(request)
    return withHeaders(res, {
      "content-type": "application/javascript; charset=utf-8",
      "cache-control": "no-cache"
    })
  }

  if (url.pathname === "/api/catalog") {
    const tag = url.searchParams.get("tag") ?? "all"
    const fail = url.searchParams.get("fail") === "1"
    if (fail && tag === "pro") {
      return Response.json(
        { error: "catalog_upstream_500", message: "Upstream pricing shards timed out for tag=pro" },
        { status: 500, headers: SECURITY_HEADERS }
      )
    }
    const items = tag === "all" ? CATALOG : CATALOG.filter((item) => item.tag === tag)
    return Response.json({ items }, { headers: SECURITY_HEADERS })
  }

  if (url.pathname === "/sitemap.xml") {
    const assetRes = await env.ASSETS.fetch(request)
    return withHeaders(assetRes, {
      "content-type": "application/xml; charset=utf-8",
      "cache-control": "public, max-age=300"
    })
  }

  if (url.pathname === "/llms.txt" || url.pathname === "/SKILL.md" || url.pathname === "/robots.txt") {
    const assetRes = await env.ASSETS.fetch(request)
    return withHeaders(assetRes, {
      "content-type": url.pathname === "/SKILL.md" ? "text/markdown; charset=utf-8" : "text/plain; charset=utf-8",
      "cache-control": "public, max-age=300"
    })
  }

  const assetRes = await env.ASSETS.fetch(request)
  if (assetRes.status === 404) {
    if (url.pathname.startsWith("/api/")) {
      return Response.json({ error: "Not found." }, { status: 404, headers: SECURITY_HEADERS })
    }
    return notFoundResponse(url.pathname)
  }
  return withHeaders(assetRes)
}
