import { describe, expect, it } from "vitest"
import {
  AUTO_SCOUT_PATH,
  maybeInjectScoutPreview,
  renderPerfObserverScript,
  scoutMiddleware,
  withScout
} from "../packages/scout/src/worker"

describe("maybeInjectScoutPreview Worker middleware", () => {
  it("leaves production HTML byte-identical and injects /__scout/auto.js only on preview hosts", async () => {
    const html = "<!doctype html><html><head><title>App</title></head><body>ok</body></html>"

    const prodReq = new Request("https://app.example.com/")
    const prodRes = await maybeInjectScoutPreview(
      prodReq,
      new Response(html, { headers: { "Content-Type": "text/html" } }),
      { appName: "app" }
    )
    expect(await prodRes.text()).toBe(html)

    const previewReq = new Request("https://pr-42.example.com/")
    const previewRes = await maybeInjectScoutPreview(
      previewReq,
      new Response(html, { headers: { "Content-Type": "text/html" } }),
      { appName: "app" }
    )
    expect(await previewRes.text()).toContain(`<script type="module" src="${AUTO_SCOUT_PATH}"></script>`)

    const scriptReq = new Request(`https://pr-42.example.com${AUTO_SCOUT_PATH}`)
    const scriptRes = await maybeInjectScoutPreview(scriptReq, new Response("Not Found", { status: 404 }), {
      appName: "app"
    })
    expect(scriptRes.status).toBe(200)
    expect(scriptRes.headers.get("content-type")).toContain("application/javascript")
    const body = await scriptRes.text()
    expect(body).toContain("window.__SCOUT__")
    expect(body).toContain("no_clipped_focus_ring")
    expect(body).toContain("no_occluded_modal")
    expect(body).toContain("no_low_contrast_controls")
    expect(body).toContain("no_silent_mutation_failure")
    expect(body).toContain("no_duplicate_fetches")
    expect(body).toContain("no_layout_shift")
    expect(body).toContain("diag_perf")
    expect(() => new Function(body)).not.toThrow()
    expect(() => new Function(renderPerfObserverScript())).not.toThrow()
  })

  it("supports 1-line prod onboarding via withScout and scoutMiddleware with passive deduped reporting", async () => {
    const html = "<!doctype html><html><head><title>Prod</title></head><body>live</body></html>"

    const worker = withScout(
      {
        async fetch(_req: Request, _env: unknown, _ctx: unknown) {
          return new Response(html, { headers: { "Content-Type": "text/html" } })
        }
      },
      { mode: "prod", appName: "my-ax", gitSha: "abc123456789", reportUrl: "/api/scout/report" }
    )

    const prodPage = await worker.fetch(new Request("https://my.ax.example.com/"), {}, {})
    expect(await prodPage.text()).toContain(`<script type="module" src="${AUTO_SCOUT_PATH}"></script>`)

    const prodScript = await worker.fetch(new Request(`https://my.ax.example.com${AUTO_SCOUT_PATH}`), {}, {})
    expect(prodScript.status).toBe(200)
    const scriptBody = await prodScript.text()
    expect(scriptBody).toContain('"/api/scout/report"')
    expect(scriptBody).toContain("scout=silent")
    expect(scriptBody).toContain("scout:reported:")
    expect(() => new Function(scriptBody)).not.toThrow()

    const fnWorker = withScout(
      () => new Response(html, { headers: { "Content-Type": "text/html" } }),
      { mode: "prod", appName: "fn-app" }
    )
    const fnPage = await fnWorker(new Request("https://fn.example.com/"), {}, {})
    expect(await fnPage.text()).toContain(AUTO_SCOUT_PATH)

    const mw = scoutMiddleware({ mode: "prod", appName: "hono-app", reportUrl: "/api/scout/report" })
    const scriptCtx = {
      req: { raw: new Request(`https://hono.example.com${AUTO_SCOUT_PATH}`), url: `https://hono.example.com${AUTO_SCOUT_PATH}` },
      res: new Response("Not Found", { status: 404 })
    }
    const directScript = await mw(scriptCtx, async () => {})
    expect(directScript?.status).toBe(200)

    const htmlCtx = {
      req: { raw: new Request("https://hono.example.com/"), url: "https://hono.example.com/" },
      res: new Response(html, { headers: { "Content-Type": "text/html" } })
    }
    await mw(htmlCtx, async () => {})
    expect(await htmlCtx.res.text()).toContain(AUTO_SCOUT_PATH)
  })
})
