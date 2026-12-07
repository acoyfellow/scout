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

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)

    if (url.pathname === "/health") {
      return Response.json({ ok: true, service: "scout" })
    }

    if (url.pathname === "/brand") {
      return Response.redirect(new URL("/brand/", url.origin), 302)
    }

    if (url.pathname === "/docs" || url.pathname.startsWith("/docs/")) {
      return env.ASSETS.fetch(new Request(new URL("/", url.origin), request))
    }

    if (url.pathname === "/api/catalog") {
      const tag = url.searchParams.get("tag") ?? "all"
      const fail = url.searchParams.get("fail") === "1"
      if (fail && tag === "pro") {
        return Response.json(
          { error: "catalog_upstream_500", message: "Upstream pricing shards timed out for tag=pro" },
          { status: 500 }
        )
      }
      const items = tag === "all" ? CATALOG : CATALOG.filter((item) => item.tag === tag)
      return Response.json({ items })
    }

    if (url.pathname === "/llms.txt" || url.pathname === "/SKILL.md" || url.pathname === "/robots.txt") {
      const assetRes = await env.ASSETS.fetch(request)
      const headers = new Headers(assetRes.headers)
      headers.set("content-type", url.pathname === "/SKILL.md" ? "text/markdown; charset=utf-8" : "text/plain; charset=utf-8")
      return new Response(assetRes.body, { status: assetRes.status, headers })
    }

    return env.ASSETS.fetch(request)
  }
}
