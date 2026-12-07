import { renderBadgeSvg, renderReportHtml } from "./reportPage.ts"
import { runPublicBrowserScan, type PublicScanReport } from "./scanner.ts"
import { parsePublicScanUrl } from "./urlGuard.ts"

interface R2ObjectLike {
  readonly body: ReadableStream
  readonly text: () => Promise<string>
  readonly json: <T = unknown>() => Promise<T>
}

interface R2BucketLike {
  readonly get: (key: string) => Promise<R2ObjectLike | null>
  readonly put: (
    key: string,
    value: string | Uint8Array | ArrayBuffer,
    opts?: { readonly httpMetadata?: { readonly contentType?: string } }
  ) => Promise<void>
}

interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>
  }
  BROWSER?: unknown
  REPORTS?: R2BucketLike
}

const CATALOG = [
  { id: "edge-logs", name: "Edge Log Push", tag: "pro", priceCents: 1500 },
  { id: "audit-trail", name: "Audit Trail", tag: "security", priceCents: 2000 },
  { id: "sso-saml", name: "SAML SSO", tag: "security", priceCents: 2500 },
  { id: "priority-builds", name: "Priority Build Queue", tag: "pro", priceCents: 1900 }
]

const DOCUMENT_CSP =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline' https://static.cloudflareinsights.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https: https://cloudflareinsights.com; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'"

const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()"
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000
const REFRESH_COOLDOWN_MS = 15 * 60 * 1000
const RATE_WINDOW_MS = 10 * 60 * 1000
const RATE_MAX_SCANS = 8
const ipHits = new Map<string, number[]>()

const allowFreshScan = (ip: string): boolean => {
  const now = Date.now()
  const recent = (ipHits.get(ip) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS)
  if (recent.length >= RATE_MAX_SCANS) return false
  recent.push(now)
  ipHits.set(ip, recent)
  return true
}

const withHeaders = (res: Response, extra: Record<string, string> = {}) => {
  const headers = new Headers(res.headers)
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) headers.set(k, v)
  for (const [k, v] of Object.entries(extra)) headers.set(k, v)
  return new Response(res.body, { status: res.status, headers })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === "/health") {
      return Response.json({ ok: true, service: "scout" }, { headers: SECURITY_HEADERS })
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
      const shotKey = `shots/${parsed.slug}.jpg`

      if (env.REPORTS) {
        const cachedObj = await env.REPORTS.get(reportKey).catch(() => null)
        if (cachedObj) {
          const cached = await cachedObj.json<PublicScanReport>().catch(() => null)
          if (cached && cached.layers?.[0]?.output) {
            const ageMs = Date.now() - Date.parse(cached.scannedAt)
            const canUseCache = !body.refresh ? ageMs < CACHE_TTL_MS : ageMs < REFRESH_COOLDOWN_MS
            if (canUseCache) {
              return Response.json(
                {
                  slug: cached.slug,
                  url: cached.url,
                  cached: true,
                  reportUrl: `${url.origin}/r/${encodeURIComponent(cached.slug)}`,
                  shotUrl: `${url.origin}/r/${encodeURIComponent(cached.slug)}/shot.jpg`,
                  badgeUrl: `${url.origin}/badge/${encodeURIComponent(cached.slug)}.svg`,
                  report: cached
                },
                { headers: SECURITY_HEADERS }
              )
            }
          }
        }
      }

      if (!env.BROWSER) {
        return Response.json({ error: "Browser Rendering binding not configured." }, { status: 503, headers: SECURITY_HEADERS })
      }

      const ip = request.headers.get("cf-connecting-ip") ?? "anon"
      if (!allowFreshScan(ip)) {
        return Response.json(
          { error: "Rate limit reached (8 fresh scans per 10 minutes). Cached reports remain unlimited." },
          { status: 429, headers: SECURITY_HEADERS }
        )
      }

      try {
        const { report, screenshot } = await runPublicBrowserScan(env.BROWSER, parsed)
        if (env.REPORTS) {
          await Promise.all([
            env.REPORTS.put(reportKey, JSON.stringify(report), {
              httpMetadata: { contentType: "application/json; charset=utf-8" }
            }),
            env.REPORTS.put(shotKey, screenshot, {
              httpMetadata: { contentType: "image/jpeg" }
            })
          ])
        }
        return Response.json(
          {
            slug: report.slug,
            url: report.url,
            cached: false,
            reportUrl: `${url.origin}/r/${encodeURIComponent(report.slug)}`,
            shotUrl: `${url.origin}/r/${encodeURIComponent(report.slug)}/shot.jpg`,
            badgeUrl: `${url.origin}/badge/${encodeURIComponent(report.slug)}.svg`,
            report
          },
          { headers: SECURITY_HEADERS }
        )
      } catch (err) {
        return Response.json(
          { error: `Scan failed: ${err instanceof Error ? err.message : String(err)}` },
          { status: 502, headers: SECURITY_HEADERS }
        )
      }
    }

    if (url.pathname.startsWith("/api/report/")) {
      const slug = decodeURIComponent(url.pathname.slice("/api/report/".length)).replace(/\/+$/, "")
      const obj = slug && env.REPORTS ? await env.REPORTS.get(`reports/${slug}.json`).catch(() => null) : null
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
      const slug = decodeURIComponent(url.pathname.slice("/badge/".length, -4))
      const obj = slug && env.REPORTS ? await env.REPORTS.get(`reports/${slug}.json`).catch(() => null) : null
      const report = obj ? await obj.json<PublicScanReport>().catch(() => null) : null
      return new Response(renderBadgeSvg(report), {
        headers: {
          ...SECURITY_HEADERS,
          "content-type": "image/svg+xml; charset=utf-8",
          "cache-control": "public, max-age=300"
        }
      })
    }

    if (url.pathname.startsWith("/r/")) {
      const rest = url.pathname.slice("/r/".length)
      if (rest.endsWith("/shot.jpg")) {
        const slug = decodeURIComponent(rest.slice(0, -"/shot.jpg".length))
        const obj = slug && env.REPORTS ? await env.REPORTS.get(`shots/${slug}.jpg`).catch(() => null) : null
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

      const slug = decodeURIComponent(rest).replace(/\/+$/, "")
      const obj = slug && env.REPORTS ? await env.REPORTS.get(`reports/${slug}.json`).catch(() => null) : null
      if (!obj) {
        return Response.redirect(new URL("/", url.origin), 302)
      }
      const report = await obj.json<PublicScanReport>()
      return new Response(renderReportHtml(report, url.origin), {
        headers: {
          ...SECURITY_HEADERS,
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

    if (url.pathname === "/docs" || url.pathname.startsWith("/docs/")) {
      const seg = url.pathname.replace(/^\/docs\/?/, "").replace(/\/.*$/, "")
      const docsMeta: Record<string, { title: string; desc: string; path: string; body: string }> = {
        "": {
          title: "Start Here — scout Docs (Quickstart & 19 Verification Layers)",
          desc: "Run a zero-install Scout sweep against any URL or PR preview, inspect ranked findings, or connect via stdio MCP and /SKILL.md.",
          path: "/docs",
          body: "<h1>Start Here — scout Docs</h1><p>Run Scout against any URL or PR preview with <code>npx github:acoyfellow/scout sweep &lt;url&gt; --inject --agent</code> or scan live at <a href=\"/\">scout.customer0.dev</a>.</p><p><a href=\"/docs/layers\">Next: All 19 Layers &rarr;</a></p>"
        },
        layers: {
          title: "All 19 Verification Layers — scout Docs",
          desc: "Complete catalog of all 19 built-in Scout layers across Runtime Browser (12), Frontier DST/Multi-tab (4), Formal Spock/TLA+ (1), Static Semguard (1), and Git-Diff @mutant (1).",
          path: "/docs/layers",
          body: "<h1>All 19 Verification Layers</h1><p>Scout composes 19 built-in layers across 4 planes: Runtime Browser (cdp:coverage, net:hygiene, ui:matrix, a11y:wcag, sec:hygiene, sec:taint, agent:webmcp, perf:frames, perf:inp, mem:leaks, chaos:stream, chaos:race), Frontier (state:roundtrip, meta:symmetry, dst:clock, sync:tabs), Formal (spec:spock / WASM TLA+), Static (static:semguard), and Mutation (mutate:diff).</p><p><a href=\"/docs\">&larr; Previous: Start Here</a> · <a href=\"/docs/howto\">Next: How-to Guides &rarr;</a></p>"
        },
        howto: {
          title: "How-to Guides — scout Docs",
          desc: "Task-oriented guides for Cloudflare Access authentication, CI PR gating, custom pluggable layers, failure capsule replay, and differential sweeps.",
          path: "/docs/howto",
          body: "<h1>How-to Guides</h1><p>Authenticate against Cloudflare Access via SCOUT_CF_ACCESS_TOKEN, run diff-live against preview deploys, write custom layers in .scout/layers/, and replay deterministic failure capsules.</p><p><a href=\"/docs/layers\">&larr; Previous: All 19 Layers</a> · <a href=\"/docs/reference\">Next: CLI &amp; MCP Reference &rarr;</a></p>"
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
      const meta = docsMeta[seg] ?? docsMeta[""]
      const canonicalUrl = `https://scout.customer0.dev${meta.path}`
      const base = await env.ASSETS.fetch(new Request(new URL("/", url.origin), request))
      const html = (await base.text())
        .replace(/<title>[^<]*<\/title>/, `<title>${meta.title}</title>`)
        .replace(/<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${meta.desc}" />`)
        .replace(/<link rel="canonical" href="[^"]*"\s*\/?>/, `<link rel="canonical" href="${canonicalUrl}" />`)
        .replace(/<meta property="og:url" content="[^"]*"\s*\/?>/, `<meta property="og:url" content="${canonicalUrl}" />`)
        .replace(/<meta property="og:title" content="[^"]*"\s*\/?>/, `<meta property="og:title" content="${meta.title}" />`)
        .replace(/<meta property="og:description" content="[^"]*"\s*\/?>/, `<meta property="og:description" content="${meta.desc}" />`)
        .replace(/<noscript>[\s\S]*?<\/noscript>/, `<noscript><main style="max-width:760px;margin:48px auto;padding:0 20px;font-family:system-ui,sans-serif;line-height:1.6;color:#1a1614">${meta.body}</main></noscript>`)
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

    if (url.pathname === "/llms.txt" || url.pathname === "/SKILL.md" || url.pathname === "/robots.txt") {
      const assetRes = await env.ASSETS.fetch(request)
      return withHeaders(assetRes, {
        "content-type": url.pathname === "/SKILL.md" ? "text/markdown; charset=utf-8" : "text/plain; charset=utf-8"
      })
    }

    return withHeaders(await env.ASSETS.fetch(request))
  }
}
