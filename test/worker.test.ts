import { describe, expect, it } from "vitest"
import { AUTO_SCOUT_PATH, maybeInjectScoutPreview } from "../packages/scout/src/worker"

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
    expect(await scriptRes.text()).toContain("window.__SCOUT__")
  })
})
