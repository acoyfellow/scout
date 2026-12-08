import { describe, expect, it } from "vitest"
import { BUILTIN_LAYER_COUNT } from "../packages/scout/src/layers/catalog.ts"
import { renderBadgeSvg, renderReportHtml, shellQuote } from "../worker/src/reportPage.ts"
import { getScoutVersion, getSensorScript, handleFetch, runInternalScan } from "../worker/src/router.ts"
import { computeGrade, PUBLIC_REPORT_SCHEMA_VERSION, type PublicScanReport } from "../worker/src/scanner.ts"

describe("Scout Service Binding RPC and /sensor.js", () => {
  it("exposes GET /sensor.js, WorkerEntrypoint RPC scan/sensorScript/version, and strict report/badge CSP", async () => {
    const ver = getScoutVersion()
    expect(ver.layerCount).toBe(BUILTIN_LAYER_COUNT)
    expect(ver.layerCount).toBe(23)
    expect(ver.schemaVersion).toBe(PUBLIC_REPORT_SCHEMA_VERSION)

    const sensorJs = getSensorScript({ appName: "spore", mode: "preview" })
    expect(sensorJs).toContain("window.__SCOUT__")
    expect(() => new Function(sensorJs)).not.toThrow()

    const envNoBrowser = {
      ASSETS: { fetch: async () => new Response("ok") },
      SCAN_RATE_LIMITER: { limit: async () => ({ success: false }) }
    }

    const sensorRes = await handleFetch(
      new Request("https://scout.customer0.dev/sensor.js?appName=spore&mode=preview"),
      envNoBrowser
    )
    expect(sensorRes.status).toBe(200)
    expect(sensorRes.headers.get("content-type")).toContain("application/javascript")
    expect(sensorRes.headers.get("x-scout-version")).toBe(ver.version)
    const sensorBody = await sensorRes.text()
    expect(() => new Function(sensorBody)).not.toThrow()

    const blockedRpc = await runInternalScan(envNoBrowser, "http://127.0.0.1:8080/admin")
    expect(blockedRpc.ok).toBe(false)
    if (!blockedRpc.ok) expect(blockedRpc.status).toBe(400)

    const bypassedRateRpc = await runInternalScan(envNoBrowser, "https://spore.customer0.dev/")
    expect(bypassedRateRpc.ok).toBe(false)
    if (!bypassedRateRpc.ok) expect(bypassedRateRpc.status).toBe(503)

    expect(computeGrade([], [{ status: "error" }]).grade).toBe("INCOMPLETE")
    expect(renderBadgeSvg(null)).toContain("unscanned")
    expect(shellQuote("https://x.com/$(id)'a")).toBe("'https://x.com/$(id)'\\''a'")

    const sample: PublicScanReport = {
      schemaVersion: PUBLIC_REPORT_SCHEMA_VERSION,
      scanId: "deadbeef",
      slug: "example.com",
      url: "https://example.com/",
      host: "example.com",
      title: "Example",
      scannedAt: new Date().toISOString(),
      durationMs: 1200,
      grade: "B",
      score: 84,
      metrics: {
        transferKb: 100,
        requests: 4,
        failedRequests: 0,
        unusedJsKb: 0,
        unusedJsPct: 0,
        idleMutationsPerSec: 0,
        consoleErrors: 0,
        pageErrors: 0,
        mobileOverflowPx: 0
      },
      layers: [{ id: "net:hygiene", status: "warn", findings: 1, durationMs: 2, output: "1 warn" }],
      findings: []
    }
    const html = renderReportHtml(sample, "https://scout.customer0.dev")
    expect(html).toContain('<meta name="robots" content="noindex, nofollow" />')
    expect(html).toContain("st-warn")

    const store = new Map<string, string | Uint8Array>([
      ["reports/example.com.json", JSON.stringify(sample)],
      ["shots/example.com/deadbeef.jpg", new Uint8Array([0xff, 0xd8, 0xff])]
    ])
    const envWithR2 = {
      ASSETS: { fetch: async () => new Response("ok") },
      REPORTS: {
        get: async (key: string) => {
          const val = store.get(key)
          if (val === undefined) return null
          return {
            body: new ReadableStream({
              start(ctrl) {
                ctrl.enqueue(typeof val === "string" ? new TextEncoder().encode(val) : val)
                ctrl.close()
              }
            }),
            text: async () => (typeof val === "string" ? val : ""),
            json: async <T,>() => JSON.parse(String(val)) as T
          }
        },
        put: async () => {}
      }
    }

    const repRes = await handleFetch(new Request("https://scout.customer0.dev/r/example.com"), envWithR2)
    expect(repRes.status).toBe(200)
    expect(repRes.headers.get("content-security-policy")).toContain("default-src 'none'")

    const badgeRes = await handleFetch(new Request("https://scout.customer0.dev/badge/example.com.svg"), envWithR2)
    expect(badgeRes.status).toBe(200)
    expect(badgeRes.headers.get("content-security-policy")).toContain("sandbox")

    const shotRes = await handleFetch(new Request("https://scout.customer0.dev/r/example.com/shot.jpg"), envWithR2)
    expect(shotRes.status).toBe(200)
    expect(shotRes.headers.get("content-type")).toBe("image/jpeg")
  })
})
