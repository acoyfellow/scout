interface Env {
  ASSETS: {
    fetch: (request: Request) => Promise<Response>
  }
}

const CATALOG = [
  { id: "edge-logs", name: "Edge Log Push", tag: "pro", priceCents: 1500 },
  { id: "audit-trail", name: "Audit Trail", tag: "security", priceCents: 2000 },
  { id: "sso-saml", name: "SAML SSO", tag: "security", priceCents: 2500 },
  { id: "priority-builds", name: "Priority Build Queue", tag: "pro", priceCents: 1900 }
]

const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()"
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

    if (url.pathname === "/docs" || url.pathname.startsWith("/docs/")) {
      const base = await env.ASSETS.fetch(new Request(new URL("/", url.origin), request))
      const html = (await base.text())
        .replace(/<title>[^<]*<\/title>/, "<title>Docs (19 layers) — scout 4-plane verification engine</title>")
        .replace(
          /<link rel="canonical" href="[^"]*"\s*\/?>/,
          '<link rel="canonical" href="https://scout.customer0.dev/docs" />'
        )
        .replace(
          /<meta property="og:url" content="[^"]*"\s*\/?>/,
          '<meta property="og:url" content="https://scout.customer0.dev/docs" />'
        )
        .replace(
          /<meta property="og:title" content="[^"]*"\s*\/?>/,
          '<meta property="og:title" content="scout Docs — All 19 Verification Layers &amp; 4 Planes" />'
        )
      return new Response(html, {
        status: base.status,
        headers: {
          ...SECURITY_HEADERS,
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
