import { describe, expect, it } from "vitest"
import { diffFormControlsAfterBack } from "../packages/scout/src/layers/stateRoundtrip.ts"
import { renderReportHtml } from "../worker/src/reportPage.ts"
import { handleFetch } from "../worker/src/router.ts"
import { PUBLIC_REPORT_SCHEMA_VERSION, type PublicScanReport } from "../worker/src/scanner.ts"

describe("History Back dead-form detection and /r/* report fixes", () => {
  it("flags form controls that return disabled, readOnly, or stuck busy after History Back", () => {
    const before = [
      { key: "#scan-input", label: "Website URL", tag: "input", disabled: false, readOnly: false, busy: false, text: "" },
      { key: "#scan-submit", label: "Scan a URL", tag: "button", disabled: false, readOnly: false, busy: false, text: "Scan a URL" }
    ]
    const stuckAfter = [
      { key: "#scan-input", label: "Website URL", tag: "input", disabled: false, readOnly: true, busy: false, text: "" },
      { key: "#scan-submit", label: "Scanning...", tag: "button", disabled: true, readOnly: false, busy: true, text: "Scanning..." }
    ]
    const hits = diffFormControlsAfterBack(before, stuckAfter)
    expect(hits).toHaveLength(1)
    expect(hits[0]!.kind).toBe("history_back_dead_form")

    const cleanAfter = [
      { key: "#scan-input", label: "Website URL", tag: "input", disabled: false, readOnly: false, busy: false, text: "" },
      { key: "#scan-submit", label: "Scan a URL", tag: "button", disabled: false, readOnly: false, busy: false, text: "Scan a URL" }
    ]
    expect(diffFormControlsAfterBack(before, cleanAfter)).toHaveLength(0)
  })

  it("renders /r/* report with <main>, labeled scan input, inline rescan status, pageshow reset, and Cloudflare Insights CSP", async () => {
    const sample: PublicScanReport = {
      schemaVersion: PUBLIC_REPORT_SCHEMA_VERSION,
      scanId: "1234abcd",
      slug: "scout.customer0.dev",
      url: "https://scout.customer0.dev/",
      host: "scout.customer0.dev",
      title: "scout",
      scannedAt: new Date().toISOString(),
      durationMs: 900,
      grade: "A+",
      score: 100,
      metrics: {
        transferKb: 42,
        requests: 3,
        failedRequests: 0,
        unusedJsKb: 0,
        unusedJsPct: 0,
        idleMutationsPerSec: 0,
        consoleErrors: 0,
        pageErrors: 0,
        mobileOverflowPx: 0
      },
      layers: [],
      findings: []
    }
    const html = renderReportHtml(sample, "https://scout.customer0.dev")
    expect(html).toContain('<main class="wrap">')
    expect(html).toContain('aria-label="Website URL to scan"')
    expect(html).toContain('id="rescan-status"')
    expect(html).toContain('window.addEventListener("pageshow", resetScanControls)')

    const store = new Map<string, string>([["reports/scout.customer0.dev.json", JSON.stringify(sample)]])
    const res = await handleFetch(new Request("https://scout.customer0.dev/r/scout.customer0.dev"), {
      ASSETS: { fetch: async () => new Response("ok") },
      REPORTS: {
        get: async (k) => {
          const v = store.get(k)
          if (!v) return null
          return {
            body: new ReadableStream({
              start(c) {
                c.enqueue(new TextEncoder().encode(v))
                c.close()
              }
            }),
            text: async () => v,
            json: async <T,>() => JSON.parse(v) as T
          }
        },
        put: async () => {}
      }
    })
    const csp = res.headers.get("content-security-policy") ?? ""
    expect(csp).toContain("https://static.cloudflareinsights.com")
    expect(csp).toContain("https://cloudflareinsights.com")
    expect(csp).toContain("form-action 'self'")
  })
})
