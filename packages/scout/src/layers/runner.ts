import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { a11yWcagLayer } from "./a11yWcag.ts"
import { agentWebmcpLayer } from "./agentWebmcp.ts"
import { cdpCoverageLayer } from "./cdpCoverage.ts"
import { chaosRaceLayer } from "./chaosRace.ts"
import { dstClockLayer } from "./dstClock.ts"
import { framePacingLayer } from "./framePacing.ts"
import { inputLatencyLayer } from "./inputLatency.ts"
import { memLeaksLayer } from "./memLeaks.ts"
import { metaSymmetryLayer } from "./metaSymmetry.ts"
import { mutateDiffLayer } from "./mutateDiff.ts"
import { netHygieneLayer } from "./netHygiene.ts"
import { perfBootLayer } from "./perfBoot.ts"
import { perfRendersLayer } from "./perfRenders.ts"
import { perfTraceLayer } from "./perfTrace.ts"
import { perfWireLayer } from "./perfWire.ts"
import { secHygieneLayer } from "./secHygiene.ts"
import { secTaintLayer } from "./secTaint.ts"
import { semguardLayer } from "./semguardLayer.ts"
import { spockLayer } from "./spockLayer.ts"
import { stateRoundtripLayer } from "./stateRoundtrip.ts"
import { streamChaosLayer } from "./streamChaos.ts"
import { syncTabsLayer } from "./syncTabs.ts"
import { uiMatrixLayer } from "./uiMatrix.ts"
import {
  makeFindingId,
  severityWeight,
  type ConsoleRecord,
  type LayerContext,
  type LayerTiming,
  type NetworkRecord,
  type ScoutFinding,
  type ScoutLayer,
  type SweepReport,
  type WsRecord
} from "./types.ts"

export const BUILTIN_LAYERS: readonly ScoutLayer[] = [
  cdpCoverageLayer,
  netHygieneLayer,
  uiMatrixLayer,
  a11yWcagLayer,
  secHygieneLayer,
  secTaintLayer,
  agentWebmcpLayer,
  framePacingLayer,
  inputLatencyLayer,
  perfBootLayer,
  perfRendersLayer,
  perfTraceLayer,
  perfWireLayer,
  memLeaksLayer,
  streamChaosLayer,
  chaosRaceLayer,
  stateRoundtripLayer,
  dstClockLayer,
  syncTabsLayer,
  metaSymmetryLayer,
  spockLayer,
  semguardLayer,
  mutateDiffLayer
]

export const LAYER_PACKS: Record<string, readonly string[]> = {
  fast: ["cdp:coverage", "net:hygiene", "ui:matrix", "a11y:wcag", "sec:hygiene", "spec:spock", "static:semguard"],
  deep: BUILTIN_LAYERS.map((l) => l.id),
  all: BUILTIN_LAYERS.map((l) => l.id),
  perf: ["cdp:coverage", "net:hygiene", "perf:frames", "perf:inp", "perf:boot", "perf:renders", "perf:trace", "perf:wire"],
  bugs: [
    "ui:matrix",
    "a11y:wcag",
    "sec:hygiene",
    "sec:taint",
    "agent:webmcp",
    "mem:leaks",
    "chaos:stream",
    "chaos:race",
    "state:roundtrip",
    "meta:symmetry",
    "dst:clock",
    "sync:tabs",
    "spec:spock",
    "static:semguard",
    "mutate:diff"
  ],
  a11y: ["a11y:wcag", "ui:matrix"],
  chaos: ["chaos:race", "chaos:stream"],
  agent: ["agent:webmcp", "sec:taint"],
  frontier: ["state:roundtrip", "dst:clock", "sync:tabs", "meta:symmetry"],
  mutate: ["mutate:diff"]
}

export const loadCustomLayers = async (cwd: string): Promise<readonly ScoutLayer[]> => {
  const dir = path.join(cwd, ".scout", "layers")
  if (!existsSync(dir)) return []
  const loaded: ScoutLayer[] = []
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".mjs") && !name.endsWith(".js") && !name.endsWith(".ts")) continue
    try {
      const mod = await import(pathToFileURL(path.join(dir, name)).href)
      const layer = (mod.default ?? mod.layer) as ScoutLayer | undefined
      if (layer && typeof layer.id === "string" && typeof layer.run === "function") {
        loaded.push(layer)
      }
    } catch {}
  }
  return loaded
}

export const resolveLayers = (
  allLayers: readonly ScoutLayer[],
  pack: string | null,
  explicitIds: readonly string[] | null
): readonly ScoutLayer[] => {
  if (explicitIds && explicitIds.length > 0) {
    const wanted = new Set(explicitIds)
    return allLayers.filter((l) => wanted.has(l.id))
  }
  const ids = LAYER_PACKS[pack ?? "fast"] ?? LAYER_PACKS.fast!
  const wanted = new Set(ids)
  return allLayers.filter((l) => wanted.has(l.id) || !BUILTIN_LAYERS.some((b) => b.id === l.id))
}

export const attachNetworkCollector = (
  page: any
): {
  networkLog: NetworkRecord[]
  consoleLog: ConsoleRecord[]
  pageErrors: string[]
  wsEvents: WsRecord[]
} => {
  const networkLog: NetworkRecord[] = []
  const consoleLog: ConsoleRecord[] = []
  const pageErrors: string[] = []
  const wsEvents: WsRecord[] = []

  page.on("response", async (res: any) => {
    try {
      const req = res.request()
      const headers = res.headers()
      const frame = req.frame()
      const mainFrame = page.mainFrame()
      const isSubframe = frame !== mainFrame
      const timing = req.timing ? req.timing() : null
      const durationMs =
        timing && timing.responseEnd > 0 && timing.requestStart >= 0
          ? Math.max(0, Math.round(timing.responseEnd - timing.requestStart))
          : 0
      const contentLength = Number(headers["content-length"] ?? 0)
      const bodyLen = contentLength > 0 ? contentLength : 0
      let decodedBytes = bodyLen
      if (bodyLen === 0 && res.status() === 200 && /(javascript|json|text|svg|html|css)/i.test(headers["content-type"] ?? "")) {
        const buf = await res.body().catch(() => null)
        if (buf) decodedBytes = buf.byteLength
      }
      const redirectedFrom = req.redirectedFrom ? req.redirectedFrom()?.url() ?? null : null
      networkLog.push({
        url: res.url(),
        method: req.method(),
        status: res.status(),
        resourceType: req.resourceType(),
        frameUrl: frame ? frame.url() : "",
        isSubframe,
        contentType: headers["content-type"] ?? "",
        contentEncoding: headers["content-encoding"] ?? "",
        cacheControl: headers["cache-control"] ?? "",
        csp: headers["content-security-policy"] ?? "",
        transferBytes: bodyLen || decodedBytes,
        decodedBytes: decodedBytes || bodyLen,
        durationMs,
        timestampMs: Date.now(),
        redirectedFrom
      })
    } catch {}
  })

  page.on("console", (msg: any) => {
    const loc = msg.location ? msg.location() : { url: "", lineNumber: 0, columnNumber: 0 }
    consoleLog.push({
      type: msg.type(),
      text: msg.text(),
      url: loc.url ?? "",
      lineNumber: loc.lineNumber ?? 0,
      columnNumber: loc.columnNumber ?? 0
    })
  })

  page.on("pageerror", (err: any) => {
    pageErrors.push(err instanceof Error ? err.message : String(err))
  })

  return { networkLog, consoleLog, pageErrors, wsEvents }
}

export const findingsFromPerfSnapshot = (url: string, snap: any): ScoutFinding[] => {
  if (!snap) return []
  const findings: ScoutFinding[] = []
  for (const b of snap.bottlenecks ?? []) {
    const severity = b.severity === "high" ? "high" : "medium"
    const detailStr = String(b.detail ?? "")
    const pathMatch = detailStr.match(/((?:https?:\/\/|\/)[^\s()]+)/)
    const attribution = pathMatch ? pathMatch[1]! : b.kind
    findings.push({
      id: makeFindingId("core:perf", `${b.kind}:${detailStr.slice(0, 60)}`),
      layer: "core:perf",
      kind: "perf",
      severity,
      confidence: 0.94,
      impactScore: Math.round(severityWeight(severity) + Math.min(40, Number(b.impactMs ?? 0) / 10)),
      title: `${b.kind}: ${detailStr}`,
      attribution,
      detail: detailStr,
      ...(typeof b.impactMs === "number"
        ? { metric: { name: b.kind, value: b.impactMs, unit: "ms" } }
        : {}),
      verifySpec: {
        url,
        layer: "core:perf",
        checkId: `${b.kind}:${detailStr.slice(0, 60)}`
      }
    })
  }
  return findings
}

export const findingsFromInvariants = (url: string, inv: any): ScoutFinding[] => {
  const findings: ScoutFinding[] = []
  for (const c of inv?.checks ?? []) {
    if (c.ok) continue
    const severity = c.severity === "critical" ? "critical" : c.severity === "high" ? "high" : "medium"
    findings.push({
      id: makeFindingId("core:invariants", c.id),
      layer: "core:invariants",
      kind: "bug",
      severity,
      confidence: 0.97,
      impactScore: severityWeight(severity) + 20,
      title: `[${c.id}] ${c.title}`,
      attribution: c.id,
      detail: c.detail || `expected ${c.expected}, got ${c.actual}`,
      verifySpec: {
        url,
        layer: "core:invariants",
        checkId: c.id
      }
    })
  }
  return findings
}

export const runLayers = async (
  layers: readonly ScoutLayer[],
  ctx: LayerContext,
  seedFindings: readonly ScoutFinding[]
): Promise<{ findings: ScoutFinding[]; timings: LayerTiming[] }> => {
  const allFindings: ScoutFinding[] = [...seedFindings]
  const timings: LayerTiming[] = []

  for (const layer of layers) {
    const missing = layer.needs.filter((cap) => !ctx.capabilities.has(cap))
    if (missing.length > 0) {
      timings.push({
        id: layer.id,
        status: "skipped",
        reason: `needs ${missing.join(", ")}`,
        durationMs: 0,
        findingsCount: 0
      })
      continue
    }
    const t0 = Date.now()
    try {
      const found = await layer.run(ctx)
      allFindings.push(...found)
      timings.push({
        id: layer.id,
        status: "ok",
        durationMs: Date.now() - t0,
        findingsCount: found.length
      })
    } catch (err) {
      timings.push({
        id: layer.id,
        status: "error",
        reason: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - t0,
        findingsCount: 0
      })
    }
  }

  let processed: readonly ScoutFinding[] = allFindings
  for (const layer of layers) {
    if (!layer.postProcess) continue
    if (layer.needs.some((cap) => !ctx.capabilities.has(cap))) continue
    processed = await layer.postProcess(processed, ctx).catch(() => processed)
  }

  const hasNetPolling = processed.some((f) => f.layer === "net:hygiene" && f.verifySpec?.checkId.startsWith("polling-storm:"))
  const filtered = hasNetPolling
    ? processed.filter((f) => !(f.layer === "core:invariants" && f.verifySpec?.checkId === "no_duplicate_fetches"))
    : processed

  const dedup = new Map<string, ScoutFinding>()
  for (const f of filtered) {
    const existing = dedup.get(f.id)
    if (!existing || f.impactScore > existing.impactScore) {
      dedup.set(f.id, f)
    }
  }
  const ranked = Array.from(dedup.values()).sort((a, b) => b.impactScore - a.impactScore)
  return { findings: ranked, timings }
}

export const saveSweepReceipts = (cwd: string, report: SweepReport): string => {
  const findingsDir = path.join(cwd, ".scout", "findings")
  mkdirSync(findingsDir, { recursive: true })
  for (const f of report.findings) {
    writeFileSync(path.join(findingsDir, `${f.id}.json`), JSON.stringify(f, null, 2) + "\n")
  }
  const summaryPath = path.join(cwd, ".scout", "last-sweep.json")
  writeFileSync(summaryPath, JSON.stringify(report, null, 2) + "\n")
  return summaryPath
}

export const loadFindingReceipt = (cwd: string, ref: string): ScoutFinding | null => {
  const direct = existsSync(ref) ? ref : path.join(cwd, ".scout", "findings", `${ref.replace(/\.json$/, "")}.json`)
  if (!existsSync(direct)) return null
  return JSON.parse(readFileSync(direct, "utf8")) as ScoutFinding
}

export const formatAgentReport = (report: SweepReport): string => {
  const lines: string[] = []
  lines.push(
    `scout sweep ${report.url} (${report.durationMs}ms) — ${report.summary.total} findings (${report.summary.bugs} bugs, ${report.summary.perf} perf)`
  )
  const layerLine = report.layers
    .map((l) => `${l.id}:${l.status === "ok" ? `${l.findingsCount}/${l.durationMs}ms` : l.status}`)
    .join("  ")
  lines.push(`layers: ${layerLine}`)
  if (report.findings.length === 0) {
    lines.push("PASS — 0 findings across all active layers.")
    return lines.join("\n")
  }
  lines.push("")
  for (const f of report.findings.slice(0, 12)) {
    lines.push(
      `[${f.severity.toUpperCase()}/${f.kind}] ${f.id} (${f.layer}, score=${f.impactScore}) ${f.title}`
    )
    lines.push(`  where: ${f.attribution}`)
    lines.push(`  why:   ${f.detail}`)
    if (f.fixHint) lines.push(`  fix:   ${f.fixHint}`)
    lines.push(`  check: scout verify ${f.id}`)
  }
  if (report.findings.length > 12) {
    lines.push(`... +${report.findings.length - 12} more in .scout/last-sweep.json`)
  }
  return lines.join("\n")
}
