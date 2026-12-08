import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { netHygieneLayer } from "../packages/scout/src/layers/netHygiene"
import { DOCS_QUADRANTS } from "../client/src/docs"
import { LAYER_CATALOG } from "../packages/scout/src/layers/catalog"
import {
  BUILTIN_LAYERS,
  formatAgentReport,
  loadFindingReceipt,
  resolveLayers,
  runLayers,
  saveSweepReceipts
} from "../packages/scout/src/layers/runner"
import { secHygieneLayer } from "../packages/scout/src/layers/secHygiene"
import { stableAssetKey, type LayerContext, type NetworkRecord, type SweepReport } from "../packages/scout/src/layers/types"

const makeNet = (overrides: Partial<NetworkRecord>): NetworkRecord => ({
  url: "https://app.example.com/assets/app.a1b2c3d4.js",
  method: "GET",
  status: 200,
  resourceType: "script",
  frameUrl: "https://app.example.com/",
  isSubframe: false,
  contentType: "application/javascript",
  contentEncoding: "br",
  cacheControl: "public, max-age=31536000, immutable",
  csp: "",
  transferBytes: 12000,
  decodedBytes: 36000,
  durationMs: 40,
  timestampMs: Date.now(),
  redirectedFrom: null,
  ...overrides
})

const makeCtx = (overrides: Partial<LayerContext>): LayerContext => ({
  url: "https://app.example.com/",
  page: {
    evaluate: async () => ({ secretLocations: [], jsLinks: [] }),
    viewportSize: () => ({ width: 1280, height: 800 })
  },
  cdp: null,
  callTool: async () => ({}),
  capabilities: new Set(["dom", "fetch", "network", "keyboard", "viewport"]),
  networkLog: [],
  wsEvents: [],
  consoleLog: [],
  pageErrors: [],
  discoveredActions: [],
  ...overrides
})

describe("scout layers spine", () => {
  it("resolves fast vs deep packs and capability-gates cdp layers cleanly", async () => {
    const fast = resolveLayers(BUILTIN_LAYERS, "fast", null)
    const deep = resolveLayers(BUILTIN_LAYERS, "deep", null)
    expect(fast.map((l) => l.id)).toEqual([
      "cdp:coverage",
      "net:hygiene",
      "ui:matrix",
      "a11y:wcag",
      "sec:hygiene",
      "spec:spock",
      "static:semguard"
    ])
    expect(deep.map((l) => l.id)).toContain("perf:frames")
    expect(deep.map((l) => l.id)).toContain("perf:inp")
    expect(deep.map((l) => l.id)).toContain("mem:leaks")
    expect(deep.map((l) => l.id)).toContain("chaos:stream")

    const { timings } = await runLayers(
      [BUILTIN_LAYERS[0]!, netHygieneLayer],
      makeCtx({ capabilities: new Set(["dom", "network"]) }),
      []
    )
    expect(timings[0]).toMatchObject({ id: "cdp:coverage", status: "skipped", reason: "needs cdp" })
    expect(timings[1]).toMatchObject({ id: "net:hygiene", status: "ok", findingsCount: 0 })
  })

  it("flags uncompressed, uncached hashed, polling storms, and redirects with 0 false positives on clean traffic", async () => {
    const clean = await netHygieneLayer.run(makeCtx({ networkLog: [makeNet({})] }))
    expect(clean).toHaveLength(0)

    const dirty = await netHygieneLayer.run(
      makeCtx({
        networkLog: [
          makeNet({ contentEncoding: "", cacheControl: "no-store" }),
          makeNet({ url: "https://app.example.com/api/poll", contentType: "application/json", decodedBytes: 500 }),
          makeNet({ url: "https://app.example.com/api/poll", contentType: "application/json", decodedBytes: 500 }),
          makeNet({ url: "https://app.example.com/api/poll", contentType: "application/json", decodedBytes: 500 }),
          makeNet({ url: "https://app.example.com/final.js", redirectedFrom: "https://app.example.com/old.js" })
        ]
      })
    )
    const titles = dirty.map((f) => f.title).join("\n")
    expect(titles).toContain("Uncompressed responses")
    expect(titles).toContain("Content-hashed asset(s) not cached")
    expect(titles).toContain("Repeated GET burst: 3x /api/poll")
    expect(titles).toContain("Subresource redirect hop(s)")
  })

  it("flags deprecated CSP directives and mixed content with 0 false positives on clean pages", async () => {
    const clean = await secHygieneLayer.run(makeCtx({ networkLog: [makeNet({ csp: "default-src 'self'" })] }))
    expect(clean).toHaveLength(0)

    const dirty = await secHygieneLayer.run(
      makeCtx({
        networkLog: [
          makeNet({ csp: "default-src 'self'; navigate-to 'none'" }),
          makeNet({ url: "http://insecure.example.com/img.png" })
        ]
      })
    )
    expect(dirty.map((f) => f.title).join("\n")).toContain("Deprecated/unrecognized CSP directive")
    expect(dirty.map((f) => f.title).join("\n")).toContain("Mixed insecure HTTP subresource(s)")
  })

  it("persists finding receipts and formats a compact agent report", () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "scout-receipts-"))
    try {
      const report: SweepReport = {
        url: "https://app.example.com/",
        timestamp: new Date().toISOString(),
        durationMs: 1200,
        findings: [
          {
            id: "f_deadbeef",
            layer: "cdp:coverage",
            kind: "perf",
            severity: "high",
            confidence: 0.95,
            impactScore: 120,
            title: "Unused JS on boot: 120KB",
            attribution: "https://app.example.com/assets/app.js",
            detail: "Parsed 200KB, 120KB never executed.",
            fixHint: "Code-split lazy modals."
          }
        ],
        layers: [{ id: "cdp:coverage", status: "ok", durationMs: 40, findingsCount: 1 }],
        summary: { total: 1, bugs: 0, perf: 1, critical: 0, high: 1 }
      }
      saveSweepReceipts(tmp, report)
      const loaded = loadFindingReceipt(tmp, "f_deadbeef")
      expect(loaded?.title).toBe("Unused JS on boot: 120KB")
      const out = formatAgentReport(report)
      expect(out).toContain("scout verify f_deadbeef")
      expect(out).toContain("Unused JS on boot: 120KB")
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })

  it("normalizes hashed bundle URLs so scout verify matches across deploys", () => {
    const a = stableAssetKey("https://app.example.com/__svelte/beta.5eb0e92f.js?v=df223d97")
    const b = stableAssetKey("https://app.example.com/__svelte/beta.b88c050b.js?v=a4fbcd40")
    expect(a).toBe("/__svelte/beta.*.js")
    expect(b).toBe(a)
  })

  it("keeps catalog, docs, SKILL.md, llms.txt, and package.json strictly synchronized with BUILTIN_LAYERS", () => {
    const root = path.resolve(import.meta.dirname, "..")
    const count = BUILTIN_LAYERS.length
    expect(LAYER_CATALOG.map((l) => l.id)).toEqual(BUILTIN_LAYERS.map((l) => l.id))

    const refQuad = DOCS_QUADRANTS.find((q) => q.id === "reference")
    const refLayers = refQuad?.articles.find((a) => a.id === "ref-layers")
    expect(refLayers?.title).toBe(`Built-in Layers (${count})`)
    expect(refLayers?.table?.rows.length).toBe(count)

    const skill = readFileSync(path.join(root, "client/public/SKILL.md"), "utf8")
    const llms = readFileSync(path.join(root, "client/public/llms.txt"), "utf8")
    const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { description: string }

    expect(skill).toContain(`All ${count} Built-in Layers`)
    expect(llms).toContain(`Built-in Layers (${count})`)
    expect(pkg.description).toContain(`${count} built-in layers`)
    for (const layer of BUILTIN_LAYERS) {
      expect(skill).toContain(`\`${layer.id}\``)
      expect(llms).toContain(`\`${layer.id}\``)
    }
  })
})
