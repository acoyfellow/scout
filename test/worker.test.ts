import { describe, expect, it } from "vitest"
import { AUTO_SCOUT_PATH, maybeInjectScoutPreview, renderPerfObserverScript } from "../packages/scout/src/worker"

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
})
