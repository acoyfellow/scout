export type LayerCapability =
  | "dom"
  | "cdp"
  | "fetch"
  | "network"
  | "keyboard"
  | "viewport"
  | "multipage"
  | "clock"
  | "targets"

export type ExclusiveResource = "clock" | "network" | "storage"

export interface ActorHandle {
  readonly id: string
  readonly page: any
  readonly cdp: any | null
  readonly close: () => Promise<void>
}

export interface ActorPool {
  readonly spawn: (opts?: { readonly sameContext?: boolean }) => Promise<ActorHandle>
}

export interface ClockController {
  readonly install: (epochMs?: number) => Promise<void>
  readonly advance: (deltaMs: number) => Promise<{
    readonly nowMs: number
    readonly fired: number
    readonly pending: number
    readonly errors: readonly string[]
  }>
  readonly now: () => Promise<number>
}

export interface TargetInfo {
  readonly type: "worker" | "serviceworker" | "iframe"
  readonly url: string
}

export interface TargetTracker {
  readonly list: () => readonly TargetInfo[]
  readonly onAttached: (cb: (t: TargetInfo) => void) => void
}

export type CanonicalDigestKind = "aria" | "storage" | "dom" | "styles"

export interface DigestResult {
  readonly kind: CanonicalDigestKind
  readonly hash: string
  readonly raw: string
}

export interface StorageSnapshot {
  readonly url: string
  readonly localStorage: Record<string, string>
  readonly sessionStorage: Record<string, string>
}

export interface TraceEvent {
  readonly seq: number
  readonly tsMs: number
  readonly type: string
  readonly payload: Record<string, unknown>
}

export interface TraceBus {
  readonly emit: (type: string, payload?: Record<string, unknown>) => void
  readonly read: (type?: string) => readonly TraceEvent[]
}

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
  readonly mutateRepo?: string | null
  readonly mutateTestCmd?: string | null
  readonly mutateBase?: string | null
  readonly mutateFile?: string | null
  readonly seed?: string
  readonly rng?: (label: string) => () => number
  readonly clock?: ClockController
  readonly actors?: ActorPool
  readonly targets?: TargetTracker
  readonly trace?: TraceBus
  readonly quiesce?: (settleMs?: number) => Promise<void>
  readonly digest?: (kind: CanonicalDigestKind) => Promise<DigestResult>
  readonly snapshot?: () => Promise<StorageSnapshot>
  readonly restore?: (snap: StorageSnapshot) => Promise<void>
  readonly discoveredActions: readonly {
    readonly name: string
    readonly examples?: readonly Record<string, unknown>[]
  }[]
}

export interface ScoutLayer {
  readonly id: string
  readonly kind: "bug" | "perf" | "both"
  readonly needs: readonly LayerCapability[]
  readonly exclusive?: readonly ExclusiveResource[]
  readonly beforeNavigate?: (ctx: LayerSetupContext) => Promise<void>
  readonly run: (ctx: LayerContext) => Promise<readonly ScoutFinding[]>
  readonly shrink?: (finding: ScoutFinding, ctx: LayerContext) => Promise<ScoutFinding>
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
