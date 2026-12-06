export type LayerCapability =
  | "dom"
  | "cdp"
  | "fetch"
  | "network"
  | "keyboard"
  | "viewport"

export type FindingKind = "bug" | "perf"
export type FindingSeverity = "critical" | "high" | "medium" | "low"

export interface FindingMetric {
  readonly name: string
  readonly value: number
  readonly unit: string
  readonly threshold?: number
}

export interface ScoutFinding {
  readonly id: string
  readonly layer: string
  readonly kind: FindingKind
  readonly severity: FindingSeverity
  readonly confidence: number
  readonly impactScore: number
  readonly title: string
  readonly attribution: string
  readonly detail: string
  readonly metric?: FindingMetric
  readonly repro?: readonly string[]
  readonly fixHint?: string
  readonly verifySpec?: {
    readonly url: string
    readonly layer: string
    readonly checkId: string
    readonly baselineValue?: number
    readonly steps?: readonly Record<string, unknown>[]
  }
}

export interface NetworkRecord {
  readonly url: string
  readonly method: string
  readonly status: number
  readonly resourceType: string
  readonly frameUrl: string
  readonly isSubframe: boolean
  readonly contentType: string
  readonly contentEncoding: string
  readonly cacheControl: string
  readonly csp: string
  readonly transferBytes: number
  readonly decodedBytes: number
  readonly durationMs: number
  readonly timestampMs: number
  readonly redirectedFrom: string | null
}

export interface WsRecord {
  readonly url: string
  readonly event: "open" | "close" | "error"
  readonly code?: number
  readonly timestampMs: number
}

export interface ConsoleRecord {
  readonly type: string
  readonly text: string
  readonly url: string
  readonly lineNumber: number
  readonly columnNumber: number
}

export interface LayerSetupContext {
  readonly page: any
  readonly cdp: any | null
  readonly capabilities: ReadonlySet<LayerCapability>
}

export interface LayerContext {
  readonly url: string
  readonly page: any
  readonly cdp: any | null
  readonly callTool: (name: string, input?: Record<string, unknown>) => Promise<Record<string, unknown>>
  readonly capabilities: ReadonlySet<LayerCapability>
  readonly networkLog: readonly NetworkRecord[]
  readonly wsEvents: readonly WsRecord[]
  readonly consoleLog: readonly ConsoleRecord[]
  readonly pageErrors: readonly string[]
  readonly spockSpec?: string | null
  readonly spockModel?: string | null
  readonly spockMap?: string | null
  readonly semguardRoot?: string | null
  readonly discoveredActions: readonly {
    readonly name: string
    readonly examples?: readonly Record<string, unknown>[]
  }[]
}

export interface ScoutLayer {
  readonly id: string
  readonly kind: "bug" | "perf" | "both"
  readonly needs: readonly LayerCapability[]
  readonly beforeNavigate?: (ctx: LayerSetupContext) => Promise<void>
  readonly run: (ctx: LayerContext) => Promise<readonly ScoutFinding[]>
  readonly postProcess?: (
    findings: readonly ScoutFinding[],
    ctx: LayerContext
  ) => Promise<readonly ScoutFinding[]>
}

export interface LayerTiming {
  readonly id: string
  readonly status: "ok" | "skipped" | "error"
  readonly reason?: string
  readonly durationMs: number
  readonly findingsCount: number
}

export interface SweepReport {
  readonly url: string
  readonly timestamp: string
  readonly durationMs: number
  readonly findings: readonly ScoutFinding[]
  readonly layers: readonly LayerTiming[]
  readonly summary: {
    readonly total: number
    readonly bugs: number
    readonly perf: number
    readonly critical: number
    readonly high: number
  }
}

export const severityWeight = (severity: FindingSeverity): number => {
  if (severity === "critical") return 100
  if (severity === "high") return 70
  if (severity === "medium") return 40
  return 15
}

export const makeFindingId = (layer: string, key: string): string => {
  let h = 2166136261
  const raw = `${layer}:${key}`
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return `f_${(h >>> 0).toString(16).padStart(8, "0")}`
}

export const shortUrl = (raw: string): string => {
  try {
    const u = new URL(raw)
    return `${u.pathname}${u.search}`.slice(0, 100) || "/"
  } catch {
    return raw.slice(0, 100)
  }
}

export const stableAssetKey = (raw: string): string => {
  try {
    const u = new URL(raw)
    return u.pathname
      .replace(/([.-])[a-f0-9]{7,}(\.(?:m?js|css|wasm|woff2))$/i, "$1*$2")
      .slice(0, 100)
  } catch {
    return raw.replace(/\?.*$/, "").slice(0, 100)
  }
}
