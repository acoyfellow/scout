import { readFileSync } from "node:fs"
import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import { defineConfig, type Plugin } from "vite"

const handleCatalogApi = (
  req: { url?: string },
  res: {
    statusCode: number
    setHeader: (k: string, v: string) => void
    end: (body?: string) => void
  },
  next: () => void
) => {
  if (req.url === "/brand") {
    res.statusCode = 302
    res.setHeader("Location", "/brand/")
    res.end()
    return
  }
  if (req.url === "/brand/" || req.url === "/brand/index.html") {
    res.statusCode = 200
    res.setHeader("Content-Type", "text/html; charset=utf-8")
    res.end(readFileSync(path.join(import.meta.dirname, "public/brand/index.html"), "utf8"))
    return
  }
  if (!req.url || !req.url.startsWith("/api/catalog")) return next()
  const url = new URL(req.url, "http://127.0.0.1")
  const tag = url.searchParams.get("tag") ?? "all"
  const fail = url.searchParams.get("fail") === "1"
  res.setHeader("Content-Type", "application/json")
  if (fail && tag === "pro") {
    res.statusCode = 500
    res.end(
      JSON.stringify({
        error: "CATALOG_SHARD_TIMEOUT",
        message: "Upstream pricing index timed out for tag=pro"
      })
    )
    return
  }
  const items = [
    { id: "edge-logs", name: "Edge Log Push", tag: "pro", priceCents: 1500 },
    { id: "audit-trail", name: "Audit Trail", tag: "security", priceCents: 2000 },
    { id: "sso-saml", name: "SAML SSO", tag: "security", priceCents: 2500 },
    { id: "priority-queue", name: "Priority Build Queue", tag: "pro", priceCents: 1900 }
  ]
  const filtered = tag === "all" ? items : items.filter((item) => item.tag === tag)
  res.statusCode = 200
  res.end(JSON.stringify({ tag, items: filtered }))
}

const catalogApiPlugin = (): Plugin => ({
  name: "scout-catalog-api",
  configureServer(server) {
    server.middlewares.use(handleCatalogApi)
  },
  configurePreviewServer(server) {
    server.middlewares.use(handleCatalogApi)
  }
})

export default defineConfig({
  root: import.meta.dirname,
  plugins: [tailwindcss(), catalogApiPlugin()],
  server: {
    host: "127.0.0.1",
    port: 5211,
    strictPort: true
  },
  build: {
    outDir: "dist",
    emptyOutDir: true
  }
})
