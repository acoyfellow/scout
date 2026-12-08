import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { handleFetch } from "../worker/src/router.ts"

const ROOT = path.resolve(import.meta.dirname, "..")

describe("404, SEO basics, and vanilla PWA baseline", () => {
  it("returns real HTTP 404 HTML for unknown routes and /docs/* slugs, and JSON 404 for unknown /api/* routes", async () => {
    const env404 = {
      ASSETS: { fetch: async () => new Response("Not Found", { status: 404 }) }
    }

    const missingPage = await handleFetch(new Request("https://scout.customer0.dev/does-not-exist"), env404)
    expect(missingPage.status).toBe(404)
    expect(missingPage.headers.get("content-type")).toContain("text/html")
    const missingHtml = await missingPage.text()
    expect(missingHtml).toContain("Page not found.")
    expect(missingHtml).toContain('<meta name="robots" content="noindex" />')

    const missingDocs = await handleFetch(new Request("https://scout.customer0.dev/docs/not-real"), env404)
    expect(missingDocs.status).toBe(404)

    const missingApi = await handleFetch(new Request("https://scout.customer0.dev/api/unknown"), env404)
    expect(missingApi.status).toBe(404)
    expect(missingApi.headers.get("content-type")).toContain("application/json")
  })

  it("ships valid robots.txt, sitemap.xml, manifest.webmanifest, sw.js, and offline.html", () => {
    const robots = readFileSync(path.join(ROOT, "client/public/robots.txt"), "utf8")
    expect(robots).toContain("Disallow: /api/")
    expect(robots).toContain("Disallow: /r/")
    expect(robots).toContain("Sitemap: https://scout.customer0.dev/sitemap.xml")

    const sitemap = readFileSync(path.join(ROOT, "client/public/sitemap.xml"), "utf8")
    expect(sitemap).toContain("https://scout.customer0.dev/docs/layers")
    expect(sitemap).not.toContain("/brand/")

    const manifest = JSON.parse(readFileSync(path.join(ROOT, "client/public/manifest.webmanifest"), "utf8"))
    expect(manifest.display).toBe("standalone")
    expect(manifest.start_url).toBe("/")
    expect(Array.isArray(manifest.icons) && manifest.icons.length >= 3).toBe(true)

    const sw = readFileSync(path.join(ROOT, "client/public/sw.js"), "utf8")
    expect(sw).toContain("/offline.html")
    expect(sw).toContain("skipWaiting")

    const offline = readFileSync(path.join(ROOT, "client/public/offline.html"), "utf8")
    expect(offline).toContain("You are offline.")
  })
})
