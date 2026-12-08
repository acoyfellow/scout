import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { buildAlternatingSchedule, runAlternatingAb, summarizeAbMetric } from "../packages/scout/src/ab.ts"
import { BUILTIN_LAYER_COUNT, LAYER_CATALOG } from "../packages/scout/src/layers/catalog.ts"
import { formatLoafBlame } from "../packages/scout/src/layers/perfTrace.ts"
import { BUILTIN_LAYERS, LAYER_PACKS } from "../packages/scout/src/layers/runner.ts"
import { scanStaticPerfUiRules } from "../packages/scout/src/layers/semguardLayer.ts"
import { handleFetch } from "../worker/src/router.ts"

describe("t3code-mined perf layers, alternating A/B runner, static perf-ui, and /abomination", () => {
  it("registers perf:trace, perf:wire, perf:boot, and perf:renders across catalog and perf/deep packs", () => {
    expect(BUILTIN_LAYER_COUNT).toBe(23)
    expect(BUILTIN_LAYERS).toHaveLength(23)
    for (const id of ["perf:trace", "perf:wire", "perf:boot", "perf:renders"]) {
      expect(LAYER_CATALOG.some((l) => l.id === id)).toBe(true)
      expect(LAYER_PACKS.perf).toContain(id)
      expect(LAYER_PACKS.deep).toContain(id)
    }
  })

  it("formats LoAF blame for both node_modules packages and app scripts", () => {
    expect(
      formatLoafBlame({
        sourceURL: "https://app.dev/node_modules/prismjs/prism.js",
        sourceFunctionName: "highlightAll",
        sourceCharPosition: 412,
        invoker: "click",
        invokerType: "event-listener",
        duration: 180,
        forcedStyleAndLayoutDuration: 42
      })
    ).toBe("nm:prismjs@412 (highlightAll)")
  })

  it("runs alternating A B / B A schedules and filters noise via MAD floor", async () => {
    expect(buildAlternatingSchedule(2)).toEqual(["A", "B", "B", "A"])
    expect(summarizeAbMetric([1000, 1020], [1030, 1010], 150).verdict).toBe("noise")
    expect(summarizeAbMetric([1000, 1010], [1400, 1450], 150).verdict).toBe("regressed")
    expect(summarizeAbMetric([1500, 1520], [1000, 1010], 150).verdict).toBe("improved")

    const report = await runAlternatingAb(
      "https://a.example",
      "https://b.example",
      async (u) => ({ durationMs: u.includes("b.") ? 2200 : 1200, findingsCount: u.includes("b.") ? 5 : 0 }),
      { pairs: 2 }
    )
    expect(report.schedule).toEqual(["A", "B", "B", "A"])
    expect(report.verdict).toBe("regressed")
    expect(report.findingsCount.delta).toBe(5)
  })

  it("detects global :has() and unthrottled ResizeObserver layout reads in static perf-ui scan", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "scout-perf-ui-"))
    try {
      writeFileSync(path.join(dir, "bad.css"), "html:has(.modal-open) { overflow: hidden; }\n", "utf8")
      writeFileSync(
        path.join(dir, "bad.ts"),
        "const ro = new ResizeObserver((entries) => { const h = document.body.offsetHeight; console.log(h, entries.length) })\n",
        "utf8"
      )
      const hits = scanStaticPerfUiRules(dir, "https://example.com")
      expect(hits.some((f) => f.title.includes("no-unscoped-has"))).toBe(true)
      expect(hits.some((f) => f.title.includes("no-raw-resize-observer"))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("serves /abomination and /api/abomination/* endpoints cleanly", async () => {
    const env = {
      ASSETS: {
        fetch: async (req: Request) =>
          new Response(`<html>${new URL(req.url).pathname}</html>`, {
            status: 200,
            headers: { "content-type": "text/html" }
          })
      }
    }
    const pageRes = await handleFetch(new Request("https://scout.customer0.dev/abomination"), env)
    expect(pageRes.status).toBe(200)
    expect(await pageRes.text()).toContain("/abomination/index.html")

    const ordersRes = await handleFetch(new Request("https://scout.customer0.dev/api/abomination/orders?status=queued"), env)
    expect(ordersRes.status).toBe(200)
    const ordersJson = (await ordersRes.json()) as { items: { status: string }[] }
    expect(ordersJson.items.length).toBeGreaterThan(0)
    expect(ordersJson.items.every((i) => i.status === "queued")).toBe(true)

    const deployRes = await handleFetch(
      new Request("https://scout.customer0.dev/api/abomination/deploy", { method: "POST", body: "{}" }),
      env
    )
    expect(deployRes.status).toBe(200)
  })
})
