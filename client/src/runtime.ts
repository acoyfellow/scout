import { Command, Subscription, UiSchema } from "@effect/ui"
import { Effect, Queue, Schema, Stream } from "effect"
import {
  mountScoutDiagnostics,
  type ScoutHandle
} from "../../packages/scout/src/index"
import {
  defaultHuntPlan,
  runCoverageHunt,
  runDifferentialOracle,
  type DifferentialReport,
  type GraphEdge,
  type GraphNode,
  type HuntReport,
  type HuntStep,
  type ShrunkFinding
} from "../../packages/scout/src/hunter"
import {
  CHECKOUT_CONFORMANCE_PLAN,
  CHECKOUT_TLA_SPEC,
  initEverystateWasm,
  runConformanceHunt,
  runSpecGuidedChaos
} from "../../packages/scout/src/everystate"

export type FilterTag = "all" | "pro" | "security"
export type BillingCycle = "monthly" | "annual"
export type WorkbenchTab = "sweep" | "hunter" | "diff" | "spec" | "bench"
export type BugKey =
  | "silentPayload"
  | "staleRace"
  | "swallowed500"
  | "doubleSubmit"
  | "serialWaterfall"
  | "mainThreadStall"
  | "idleDomStorm"

export type CatalogItem = {
  readonly id: string
  readonly name: string
  readonly tag: Exclude<FilterTag, "all">
  readonly priceCents: number
}

export const INITIAL_CATALOG: readonly CatalogItem[] = [
  { id: "edge-logs", name: "Edge Log Push", tag: "pro", priceCents: 1500 },
  { id: "audit-trail", name: "Audit Trail", tag: "security", priceCents: 2000 },
  { id: "sso-saml", name: "SAML SSO", tag: "security", priceCents: 2500 },
  { id: "priority-builds", name: "Priority Build Queue", tag: "pro", priceCents: 1900 }
]

const CatalogItemSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  tag: Schema.Literals(["pro", "security"]),
  priceCents: Schema.Number
})

const GraphNodeSchema = Schema.Struct({
  hash: Schema.String,
  index: Schema.Number,
  failingIds: Schema.Array(Schema.String),
  summary: Schema.String
})

const GraphEdgeSchema = Schema.Struct({
  from: Schema.String,
  to: Schema.String,
  label: Schema.String,
  isFault: Schema.Boolean,
  triggeredFailure: Schema.Boolean
})

const FindingSchema = Schema.Struct({
  fingerprint: Schema.String,
  invariantId: Schema.String,
  title: Schema.String,
  severity: Schema.String,
  detail: Schema.String,
  expected: Schema.String,
  actual: Schema.String,
  rawStepCount: Schema.Number,
  shrunkStepCount: Schema.Number,
  shrinkAttempts: Schema.Number,
  minimalStepLabels: Schema.Array(Schema.String),
  stateHash: Schema.String,
  markdown: Schema.String
})

const DiffRowSchema = Schema.Struct({
  stepIndex: Schema.Number,
  label: Schema.String,
  baselineHash: Schema.String,
  candidateHash: Schema.String,
  matched: Schema.Boolean,
  diffSummary: Schema.String,
  diffsJson: Schema.String
})

const SpecTraceRowSchema = Schema.Struct({
  index: Schema.Number,
  stepLabel: Schema.String,
  action: Schema.NullOr(Schema.String),
  jsonLine: Schema.String,
  isFailing: Schema.Boolean
})

const SpecGuidedRowSchema = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  violatedName: Schema.NullOr(Schema.String),
  modelStates: Schema.Number,
  replayLabels: Schema.Array(Schema.String),
  reproducedBug: Schema.Boolean,
  liveStatus: Schema.String,
  nearestSummary: Schema.String
})

const WireLogSchema = Schema.Struct({
  id: Schema.Number,
  tool: Schema.String,
  inputSummary: Schema.String,
  outputSummary: Schema.String,
  durationMs: Schema.Number,
  redacted: Schema.Boolean
})

const BenchBarSchema = Schema.Struct({
  label: Schema.String,
  startMs: Schema.Number,
  durationMs: Schema.Number,
  kind: Schema.Literals(["serial", "parallel", "blocking"])
})

const BenchBottleneckSchema = Schema.Struct({
  id: Schema.String,
  bugKey: Schema.Literals(["serialWaterfall", "mainThreadStall"]),
  severity: Schema.String,
  title: Schema.String,
  attribution: Schema.String,
  impactMs: Schema.Number
})

const SweepLayerTimingSchema = Schema.Struct({
  id: Schema.String,
  durationMs: Schema.Number,
  findingsCount: Schema.Number
})

const SweepFindingSchema = Schema.Struct({
  id: Schema.String,
  layer: Schema.String,
  kind: Schema.Literals(["bug", "perf"]),
  severity: Schema.String,
  impactScore: Schema.Number,
  title: Schema.String,
  attribution: Schema.String,
  detail: Schema.String,
  fixBug: Schema.NullOr(
    Schema.Literals([
      "silentPayload",
      "staleRace",
      "swallowed500",
      "doubleSubmit",
      "serialWaterfall",
      "mainThreadStall",
      "idleDomStorm"
    ])
  )
})

export const DEFAULT_SWEEP_LAYERS: readonly string[] = [
  "mem:idle",
  "spec:everystate",
  "core:invariants",
  "perf:waterfall",
  "perf:inp",
  "ui:matrix"
]

export const ScoutModel = Schema.Struct({
  pageView: Schema.Literals(["arena", "docs"]),
  docsQuadrant: Schema.Literals(["tutorial", "howto", "reference", "explanation"]),
  activeTab: Schema.Literals(["sweep", "hunter", "diff", "spec", "bench"]),
  bugSilentPayload: Schema.Boolean,
  bugStaleRace: Schema.Boolean,
  bugSwallowed500: Schema.Boolean,
  bugDoubleSubmit: Schema.Boolean,
  bugSerialWaterfall: Schema.Boolean,
  bugMainThreadStall: Schema.Boolean,
  bugIdleDomStorm: Schema.Boolean,
  activeControl: Schema.NullOr(Schema.String),
  liveBanner: Schema.NullOr(Schema.String),
  isReplaying: Schema.Boolean,
  fixedFingerprints: Schema.Array(Schema.String),
  wireLogs: Schema.Array(WireLogSchema),
  wireCallCount: Schema.Number,
  showWireDrawer: Schema.Boolean,
  showBugDrawer: Schema.Boolean,
  isRunningSweep: Schema.Boolean,
  sweepDurationMs: Schema.NullOr(Schema.Number),
  sweepEnabledLayers: Schema.Array(Schema.String),
  sweepTimings: Schema.Array(SweepLayerTimingSchema),
  sweepFindings: Schema.Array(SweepFindingSchema),
  sweepStatesExplored: Schema.Number,
  sweepStepsExecuted: Schema.Number,
  sweepWasmStates: Schema.Number,
  isRunningBench: Schema.Boolean,
  benchDurationMs: Schema.NullOr(Schema.Number),
  benchWaterfallMs: Schema.Number,
  benchBaseWaterfallMs: Schema.Number,
  benchBlockingMs: Schema.Number,
  benchBaseBlockingMs: Schema.Number,
  benchActionMs: Schema.Number,
  benchBaseActionMs: Schema.Number,
  benchBars: Schema.Array(BenchBarSchema),
  benchBottlenecks: Schema.Array(BenchBottleneckSchema),
  billingCycle: Schema.Literals(["monthly", "annual"]),
  promoInput: Schema.String,
  appliedCoupon: Schema.NullOr(Schema.String),
  basePriceCents: Schema.Number,
  uiTotalCents: Schema.Number,
  payloadChargeCents: Schema.Number,
  selectedTag: Schema.Literals(["all", "pro", "security"]),
  renderedTag: Schema.Literals(["all", "pro", "security"]),
  catalogItems: Schema.Array(CatalogItemSchema),
  catalogLoading: Schema.Boolean,
  catalogError: Schema.NullOr(Schema.String),
  submittedOrderCount: Schema.Number,
  isRunningHunt: Schema.Boolean,
  huntDurationMs: Schema.NullOr(Schema.Number),
  stepsExecuted: Schema.Number,
  faultsInjected: Schema.Number,
  uniqueStates: Schema.Number,
  graphNodes: Schema.Array(GraphNodeSchema),
  graphEdges: Schema.Array(GraphEdgeSchema),
  findings: Schema.Array(FindingSchema),
  selectedFindingFp: Schema.NullOr(Schema.String),
  isRunningDiff: Schema.Boolean,
  diffDurationMs: Schema.NullOr(Schema.Number),
  diffRows: Schema.Array(DiffRowSchema),
  diffFirstStep: Schema.NullOr(Schema.Number),
  diffRawSteps: Schema.Number,
  diffShrunkLabels: Schema.Array(Schema.String),
  diffSelectedStep: Schema.NullOr(Schema.Number),
  isRunningSpec: Schema.Boolean,
  specError: Schema.NullOr(Schema.String),
  specDurationMs: Schema.NullOr(Schema.Number),
  specCheckStatus: Schema.NullOr(Schema.String),
  specDistinctStates: Schema.Number,
  specCheckMs: Schema.Number,
  specConformStatus: Schema.NullOr(Schema.String),
  specMatched: Schema.Number,
  specObservations: Schema.Number,
  specFailingLine: Schema.NullOr(Schema.Number),
  specMessage: Schema.NullOr(Schema.String),
  specNearestSummary: Schema.Array(Schema.String),
  specEnabledSummary: Schema.Array(Schema.String),
  specRawSteps: Schema.Number,
  specShrunkLabels: Schema.Array(Schema.String),
  specShrinkAttempts: Schema.Number,
  specTraceRows: Schema.Array(SpecTraceRowSchema),
  specGuidedRows: Schema.Array(SpecGuidedRowSchema),
  showSpecSource: Schema.Boolean,
  showSpecTrace: Schema.Boolean,
  showFindingTicket: Schema.Boolean,
  codeDrawer: Schema.Literals(["none", "cli", "sdk"]),
  connectTab: Schema.Literals(["cli", "mcp", "skill", "auth"]),
  copiedKey: Schema.NullOr(Schema.String),
  mountedHosts: Schema.Array(Schema.String)
})

export type ScoutModelType = typeof ScoutModel.Type

const isCleanMode = (): boolean =>
  typeof window !== "undefined" && new URLSearchParams(window.location.search).get("mode") === "clean"

const isDocsPath = (): boolean =>
  typeof window !== "undefined" && window.location.pathname.startsWith("/docs")

export const initialModel = (): ScoutModelType => {
  const clean = isCleanMode()
  return {
    pageView: isDocsPath() ? "docs" : "arena",
    docsQuadrant: "tutorial",
    activeTab: "sweep",
    bugSilentPayload: !clean,
    bugStaleRace: !clean,
    bugSwallowed500: !clean,
    bugDoubleSubmit: !clean,
    bugSerialWaterfall: !clean,
    bugMainThreadStall: !clean,
    bugIdleDomStorm: !clean,
    activeControl: null,
    liveBanner: null,
    isReplaying: false,
    fixedFingerprints: [],
    wireLogs: [],
    wireCallCount: 0,
    showWireDrawer: false,
    showBugDrawer: false,
    isRunningSweep: false,
    sweepDurationMs: null,
    sweepEnabledLayers: [...DEFAULT_SWEEP_LAYERS],
    sweepTimings: [],
    sweepFindings: [],
    sweepStatesExplored: 0,
    sweepStepsExecuted: 0,
    sweepWasmStates: 0,
    isRunningBench: false,
    benchDurationMs: null,
    benchWaterfallMs: 0,
    benchBaseWaterfallMs: 0,
    benchBlockingMs: 0,
    benchBaseBlockingMs: 0,
    benchActionMs: 0,
    benchBaseActionMs: 0,
    benchBars: [],
    benchBottlenecks: [],
    billingCycle: "monthly",
    promoInput: "SAVE50",
    appliedCoupon: null,
    basePriceCents: 4900,
    uiTotalCents: 4900,
    payloadChargeCents: 4900,
    selectedTag: "all",
    renderedTag: "all",
    catalogItems: [...INITIAL_CATALOG],
    catalogLoading: false,
    catalogError: null,
    submittedOrderCount: 0,
    isRunningHunt: false,
    huntDurationMs: null,
    stepsExecuted: 0,
    faultsInjected: 0,
    uniqueStates: 0,
    graphNodes: [],
    graphEdges: [],
    findings: [],
    selectedFindingFp: null,
    isRunningDiff: false,
    diffDurationMs: null,
    diffRows: [],
    diffFirstStep: null,
    diffRawSteps: 0,
    diffShrunkLabels: [],
    diffSelectedStep: null,
    isRunningSpec: false,
    specError: null,
    specDurationMs: null,
    specCheckStatus: null,
    specDistinctStates: 0,
    specCheckMs: 0,
    specConformStatus: null,
    specMatched: 0,
    specObservations: 0,
    specFailingLine: null,
    specMessage: null,
    specNearestSummary: [],
    specEnabledSummary: [],
    specRawSteps: 0,
    specShrunkLabels: [],
    specShrinkAttempts: 0,
    specTraceRows: [],
    specGuidedRows: [],
    showSpecSource: false,
    showSpecTrace: false,
    showFindingTicket: false,
    codeDrawer: "none",
    connectTab: "cli",
    copiedKey: null,
    mountedHosts: []
  }
}

export const ScoutMessage = UiSchema.TaggedEnum({
  InitializedHosts: { hosts: Schema.Array(Schema.String) },
  SwitchedPageView: { view: Schema.Literals(["arena", "docs"]) },
  SelectedDocsQuadrant: { quadrant: Schema.Literals(["tutorial", "howto", "reference", "explanation"]) },
  SwitchedTab: { tab: Schema.Literals(["sweep", "hunter", "diff", "spec", "bench"]) },
  ToggledBug: {
    bug: Schema.Literals([
      "silentPayload",
      "staleRace",
      "swallowed500",
      "doubleSubmit",
      "serialWaterfall",
      "mainThreadStall",
      "idleDomStorm"
    ])
  },
  ToggledSweepLayer: { layerId: Schema.String },
  ClickedRunSweep: {},
  ClickedFixSweepFinding: {
    bug: Schema.Literals([
      "silentPayload",
      "staleRace",
      "swallowed500",
      "doubleSubmit",
      "serialWaterfall",
      "mainThreadStall",
      "idleDomStorm"
    ])
  },
  SweepFinished: {
    durationMs: Schema.Number,
    timings: Schema.Array(SweepLayerTimingSchema),
    findings: Schema.Array(SweepFindingSchema),
    statesExplored: Schema.Number,
    stepsExecuted: Schema.Number,
    wasmStates: Schema.Number
  },
  SetAllBugs: { enabled: Schema.Boolean },
  LiveActivity: { control: Schema.NullOr(Schema.String), banner: Schema.NullOr(Schema.String) },
  WireLogAdded: { entry: WireLogSchema },
  ClickedReplayFinding: { fingerprint: Schema.String },
  ReplayFinished: { banner: Schema.NullOr(Schema.String) },
  ClickedFixFinding: {
    bug: Schema.Literals(["silentPayload", "staleRace", "swallowed500", "doubleSubmit"]),
    fingerprint: Schema.String
  },
  FixVerified: { fingerprint: Schema.String, passed: Schema.Boolean, detail: Schema.String },
  ClickedRunBench: {},
  ClickedFixSpeedBug: { bug: Schema.Literals(["serialWaterfall", "mainThreadStall"]) },
  BenchFinished: {
    durationMs: Schema.Number,
    waterfallMs: Schema.Number,
    baseWaterfallMs: Schema.Number,
    blockingMs: Schema.Number,
    baseBlockingMs: Schema.Number,
    actionMs: Schema.Number,
    baseActionMs: Schema.Number,
    bars: Schema.Array(BenchBarSchema),
    bottlenecks: Schema.Array(BenchBottleneckSchema)
  },
  SetBilling: { cycle: Schema.Literals(["monthly", "annual"]) },
  UpdatedPromoInput: { value: Schema.String },
  AppliedCoupon: { code: Schema.String },
  SelectedFilter: { tag: Schema.Literals(["all", "pro", "security"]), reqId: Schema.Number },
  CatalogPending: { tag: Schema.Literals(["all", "pro", "security"]) },
  CatalogLoaded: {
    reqId: Schema.Number,
    tag: Schema.Literals(["all", "pro", "security"]),
    items: Schema.Array(CatalogItemSchema),
    error: Schema.NullOr(Schema.String)
  },
  SubmittedOrder: {},
  ResetPreview: {},
  ClickedRunHunt: {},
  HuntProgress: {
    nodes: Schema.Array(GraphNodeSchema),
    edges: Schema.Array(GraphEdgeSchema),
    stepsExecuted: Schema.Number,
    faultsInjected: Schema.Number
  },
  HuntFinished: {
    durationMs: Schema.Number,
    stepsExecuted: Schema.Number,
    faultsInjected: Schema.Number,
    uniqueStates: Schema.Number,
    nodes: Schema.Array(GraphNodeSchema),
    edges: Schema.Array(GraphEdgeSchema),
    findings: Schema.Array(FindingSchema)
  },
  SelectedFinding: { fingerprint: Schema.String },
  ClickedRunDiff: {},
  DiffFinished: {
    durationMs: Schema.Number,
    rows: Schema.Array(DiffRowSchema),
    firstStep: Schema.NullOr(Schema.Number),
    rawSteps: Schema.Number,
    shrunkLabels: Schema.Array(Schema.String)
  },
  SelectedDiffRow: { stepIndex: Schema.Number },
  ClickedRunSpec: {},
  SpecFinished: {
    durationMs: Schema.Number,
    checkStatus: Schema.String,
    distinctStates: Schema.Number,
    checkMs: Schema.Number,
    conformStatus: Schema.String,
    matched: Schema.Number,
    observations: Schema.Number,
    failingLine: Schema.NullOr(Schema.Number),
    message: Schema.NullOr(Schema.String),
    nearestSummary: Schema.Array(Schema.String),
    enabledSummary: Schema.Array(Schema.String),
    rawSteps: Schema.Number,
    shrunkLabels: Schema.Array(Schema.String),
    shrinkAttempts: Schema.Number,
    traceRows: Schema.Array(SpecTraceRowSchema),
    guidedRows: Schema.Array(SpecGuidedRowSchema)
  },
  SpecFailed: { error: Schema.String },
  ToggledDisclosure: { panel: Schema.Literals(["specSource", "specTrace", "findingTicket", "wire", "bugs"]) },
  SelectedCodeDrawer: { drawer: Schema.Literals(["none", "cli", "sdk"]) },
  SelectedConnectTab: { tab: Schema.Literals(["cli", "mcp", "skill", "auth"]) },
  ClickedCopy: { key: Schema.String, text: Schema.String },
  ClearedCopy: {}
})

export type ScoutMessageType = typeof ScoutMessage.Type

let latestModel: ScoutModelType = initialModel()
let latestCatalogReqId = 0
let resetEpoch = 0
let inFlightSubmit = false
let scoutHandle: ScoutHandle | null = null
const findingStepsByFp = new Map<string, readonly HuntStep[]>()
const bridgeListeners = new Set<(msg: ScoutMessageType) => void>()

export const getLatestModel = (): ScoutModelType => latestModel
export const getFindingSteps = (fingerprint: string): readonly HuntStep[] =>
  findingStepsByFp.get(fingerprint) ?? []

export const syncLatestModel = (model: ScoutModelType): void => {
  latestModel = model
}

export const dispatchBridgeMessage = (msg: ScoutMessageType): void => {
  for (const fn of bridgeListeners) fn(msg)
}

export const nextCatalogReqId = (): number => ++latestCatalogReqId
export const getLatestCatalogReqId = (): number => latestCatalogReqId

const waitMs = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const fetchCatalog = async (tag: FilterTag): Promise<{ items: CatalogItem[]; error: string | null }> => {
  try {
    const res = await fetch(`/api/catalog?tag=${encodeURIComponent(tag)}`)
    if (!res.ok) {
      return {
        items: [],
        error: latestModel.bugSwallowed500 ? null : `Catalog API returned HTTP ${res.status}`
      }
    }
    const data = (await res.json()) as { items?: CatalogItem[] }
    return { items: data.items ?? [], error: null }
  } catch {
    return {
      items: [],
      error: latestModel.bugSwallowed500 ? null : "Catalog API network failure"
    }
  }
}

export const createCleanBaselineHandle = (): ScoutHandle => {
  let billingCycle: BillingCycle = "monthly"
  let appliedCoupon: string | null = null
  let selectedTag: FilterTag = "all"
  let renderedTag: FilterTag = "all"
  let catalogItems: CatalogItem[] = [...INITIAL_CATALOG]
  let catalogError: string | null = null
  let submittedOrderCount = 0
  let seq = 0
  let submitting = false

  const baseFor = (cycle: BillingCycle) => (cycle === "annual" ? 49000 : 4900)
  const totalFor = () => {
    const base = baseFor(billingCycle)
    return appliedCoupon === "SAVE50" ? Math.round(base / 2) : base
  }

  return mountScoutDiagnostics({
    appName: "acme-checkout-main",
    previewRef: "main.acme-checkout.pages.dev",
    gitSha: "e91a04d",
    enabled: true,
    exposeGlobal: false,
    getState: () => ({
      route: "/checkout",
      sessionId: "main-session",
      authCookie: "main-cookie-value",
      billingCycle,
      appliedCoupon,
      uiTotalCents: totalFor(),
      checkoutPayload: {
        plan: billingCycle === "annual" ? "pro-annual" : "pro-monthly",
        chargeCents: totalFor()
      },
      selectedFilter: selectedTag,
      renderedFilterTag: renderedTag,
      visibleAddonsCount: catalogItems.length,
      catalogError,
      submittedOrderCount
    }),
    reset: () => {
      billingCycle = "monthly"
      appliedCoupon = null
      selectedTag = "all"
      renderedTag = "all"
      catalogItems = [...INITIAL_CATALOG]
      catalogError = null
      submittedOrderCount = 0
      seq++
      submitting = false
    },
    actions: [
      {
        name: "set_billing",
        description: "Switch monthly vs annual billing.",
        examples: [{ cycle: "monthly" }, { cycle: "annual" }],
        run: (params) => {
          billingCycle = params.cycle === "annual" ? "annual" : "monthly"
          return { billingCycle, uiTotalCents: totalFor(), chargeCents: totalFor() }
        }
      },
      {
        name: "apply_coupon",
        description: "Apply promo code.",
        examples: [{ code: "SAVE50" }],
        run: (params) => {
          const code = typeof params.code === "string" ? params.code.trim().toUpperCase() : "SAVE50"
          appliedCoupon = code === "SAVE50" ? "SAVE50" : null
          return { appliedCoupon, uiTotalCents: totalFor(), chargeCents: totalFor() }
        }
      },
      {
        name: "select_filter",
        description: "Filter catalog add-ons with request-sequence guard.",
        examples: [{ tag: "all" }, { tag: "pro" }, { tag: "security" }],
        run: async (params) => {
          const raw = typeof params.tag === "string" ? params.tag : "all"
          const tag: FilterTag = raw === "pro" || raw === "security" ? raw : "all"
          selectedTag = tag
          const mySeq = ++seq
          try {
            const res = await fetch(`/api/catalog?tag=${encodeURIComponent(tag)}`)
            if (mySeq !== seq) return { ignoredStale: true }
            if (!res.ok) {
              catalogItems = []
              catalogError = `Catalog API returned HTTP ${res.status}`
              renderedTag = tag
              return { error: catalogError }
            }
            const data = (await res.json()) as { items?: CatalogItem[] }
            if (mySeq !== seq) return { ignoredStale: true }
            catalogItems = data.items ?? []
            catalogError = null
            renderedTag = tag
            return { selectedTag, renderedTag, count: catalogItems.length }
          } catch {
            if (mySeq !== seq) return { ignoredStale: true }
            catalogItems = []
            catalogError = "Catalog API network failure"
            renderedTag = tag
            return { error: catalogError }
          }
        }
      },
      {
        name: "submit_checkout",
        description: "Idempotent order submit.",
        examples: [{}],
        run: async () => {
          if (submitting || submittedOrderCount >= 1) {
            return { deduplicated: true, submittedOrderCount }
          }
          submitting = true
          await waitMs(25)
          submittedOrderCount += 1
          submitting = false
          return { submittedOrderCount }
        }
      }
    ]
  })
}

export const ensureScoutMounted = (): ScoutHandle => {
  if (scoutHandle) return scoutHandle
  scoutHandle = mountScoutDiagnostics({
    appName: "acme-checkout-preview",
    previewRef: "pr-42.acme-checkout.pages.dev",
    gitSha: "42a9c1f",
    enabled: true,
    onToolCall: (log) => {
      const inputJson = JSON.stringify(log.input)
      const outputJson = JSON.stringify(log.output)
      const redacted = outputJson.includes("[REDACTED]") || outputJson.includes("REDACTED")
      const outSummary =
        log.tool === "diag_invariants"
          ? `${String((log.output as { failingCount?: number }).failingCount ?? 0)} failing`
          : log.tool === "diag_state"
            ? `hash ${String((log.output as { stateHash?: string }).stateHash ?? "").slice(0, 8)}${redacted ? " · secrets redacted" : ""}`
            : log.tool === "diag_action"
              ? `action ${String((log.input as { name?: string }).name ?? "")} -> ok`
              : log.tool === "diag_fault"
                ? (log.input as { clear?: boolean }).clear
                  ? "cleared faults"
                  : `fault ${String((log.input as { match?: string }).match ?? "")}`
                : outputJson.slice(0, 64)
      dispatchBridgeMessage(
        ScoutMessage.WireLogAdded({
          entry: {
            id: log.id,
            tool: log.tool,
            inputSummary: inputJson === "{}" ? "{}" : inputJson.slice(0, 72),
            outputSummary: outSummary,
            durationMs: log.durationMs,
            redacted
          }
        })
      )
    },
    getState: () => ({
      route: "/checkout",
      sessionId: "demo-preview-session",
      authCookie: "demo-cookie-value",
      billingCycle: latestModel.billingCycle,
      appliedCoupon: latestModel.appliedCoupon,
      uiTotalCents: latestModel.uiTotalCents,
      checkoutPayload: {
        plan: latestModel.billingCycle === "annual" ? "pro-annual" : "pro-monthly",
        chargeCents: latestModel.payloadChargeCents
      },
      selectedFilter: latestModel.selectedTag,
      renderedFilterTag: latestModel.renderedTag,
      visibleAddonsCount: latestModel.catalogItems.length,
      catalogError: latestModel.catalogError,
      submittedOrderCount: latestModel.submittedOrderCount
    }),
    reset: async () => {
      resetEpoch++
      latestCatalogReqId++
      inFlightSubmit = false
      dispatchBridgeMessage(ScoutMessage.ResetPreview())
      await waitMs(35)
    },
    invariants: [
      {
        id: "checkout_total_matches_payload",
        title: "Displayed total matches charge payload",
        severity: "critical",
        check: () => {
          const ui = latestModel.uiTotalCents
          const payload = latestModel.payloadChargeCents
          const ok = ui === payload
          return {
            ok,
            expected: `uiTotalCents (${ui}) === checkoutPayload.chargeCents`,
            actual: `uiTotalCents=${ui}, checkoutPayload.chargeCents=${payload}`,
            detail: ok
              ? "UI total and submit charge payload match."
              : `Silent billing drift: UI shows $${(ui / 100).toFixed(2)} while submit payload still charges $${(payload / 100).toFixed(2)}.`
          }
        }
      },
      {
        id: "filter_matches_rendered_items",
        title: "Rendered catalog matches active filter (no stale response race)",
        severity: "high",
        check: () => {
          const ok = latestModel.selectedTag === latestModel.renderedTag
          return {
            ok,
            expected: `renderedFilterTag === selectedFilter (${latestModel.selectedTag})`,
            actual: `selectedFilter=${latestModel.selectedTag}, renderedFilterTag=${latestModel.renderedTag}`,
            detail: ok
              ? "Displayed add-ons match the active filter tab."
              : `Out-of-order race: active tab is "${latestModel.selectedTag}" but a slow "${latestModel.renderedTag}" response overwrote the list.`
          }
        }
      },
      {
        id: "idempotent_order_submit",
        title: "Concurrent submit creates at most one order per cart",
        severity: "critical",
        check: () => {
          const ok = latestModel.submittedOrderCount <= 1
          return {
            ok,
            expected: "submittedOrderCount <= 1",
            actual: `submittedOrderCount=${latestModel.submittedOrderCount}`,
            detail: ok
              ? "Order submission is idempotent."
              : `Double-charge race: concurrent submits created ${latestModel.submittedOrderCount} orders for the same cart.`
          }
        }
      }
    ],
    actions: [
      {
        name: "set_billing",
        description: "Switch between monthly and annual billing.",
        examples: [{ cycle: "monthly" }, { cycle: "annual" }],
        run: async (params) => {
          const cycle: BillingCycle = params.cycle === "annual" ? "annual" : "monthly"
          dispatchBridgeMessage(ScoutMessage.SetBilling({ cycle }))
          await waitMs(25)
          return {
            billingCycle: latestModel.billingCycle,
            uiTotalCents: latestModel.uiTotalCents,
            payloadChargeCents: latestModel.payloadChargeCents
          }
        }
      },
      {
        name: "apply_coupon",
        description: "Apply a promo code on the checkout preview.",
        examples: [{ code: "SAVE50" }],
        run: async (params) => {
          const code = typeof params.code === "string" && params.code.trim() ? params.code.trim() : "SAVE50"
          dispatchBridgeMessage(ScoutMessage.AppliedCoupon({ code }))
          await waitMs(25)
          return {
            appliedCoupon: latestModel.appliedCoupon,
            uiTotalCents: latestModel.uiTotalCents,
            payloadChargeCents: latestModel.payloadChargeCents
          }
        }
      },
      {
        name: "select_filter",
        description: "Switch the add-on filter and fetch /api/catalog.",
        examples: [{ tag: "all" }, { tag: "pro" }, { tag: "security" }],
        run: async (params) => {
          const raw = typeof params.tag === "string" ? params.tag : "pro"
          const tag: FilterTag = raw === "pro" || raw === "security" ? raw : "all"
          const myEpoch = resetEpoch
          const reqId = nextCatalogReqId()
          dispatchBridgeMessage(ScoutMessage.CatalogPending({ tag }))
          const res = await fetchCatalog(tag)
          if (myEpoch !== resetEpoch) {
            return { discardedAcrossReset: true }
          }
          const shouldDrop = !latestModel.bugStaleRace && reqId !== latestCatalogReqId
          if (!shouldDrop) {
            dispatchBridgeMessage(
              ScoutMessage.CatalogLoaded({ reqId, tag, items: res.items, error: res.error })
            )
            await waitMs(15)
          }
          return {
            selectedTag: latestModel.selectedTag,
            renderedTag: latestModel.renderedTag,
            count: latestModel.catalogItems.length,
            error: latestModel.catalogError
          }
        }
      },
      {
        name: "submit_checkout",
        description: "Submit the checkout order.",
        examples: [{}],
        run: async () => {
          if (!latestModel.bugDoubleSubmit && (inFlightSubmit || latestModel.submittedOrderCount >= 1)) {
            return { deduplicated: true, submittedOrderCount: latestModel.submittedOrderCount }
          }
          inFlightSubmit = true
          await waitMs(25)
          dispatchBridgeMessage(ScoutMessage.SubmittedOrder())
          await waitMs(15)
          inFlightSubmit = false
          return { submittedOrderCount: latestModel.submittedOrderCount }
        }
      }
    ]
  })
  return scoutHandle
}

const mapFinding = (f: ShrunkFinding) => ({
  fingerprint: f.fingerprint,
  invariantId: f.invariantId,
  title: f.title,
  severity: f.severity,
  detail: f.detail,
  expected: f.expected,
  actual: f.actual,
  rawStepCount: f.rawStepCount,
  shrunkStepCount: f.shrunkStepCount,
  shrinkAttempts: f.shrinkAttempts,
  minimalStepLabels: f.minimalSteps.map((s) => s.label),
  stateHash: f.stateHash,
  markdown: f.markdown
})

export class InitScout extends Command.Service<InitScout>()("scout/InitScout", {
  success: ScoutMessage
}) {
  static readonly layer = this.toLayer(() =>
    Effect.sync(() => {
      const handle = ensureScoutMounted()
      return ScoutMessage.InitializedHosts({ hosts: [...handle.mountedHosts] })
    })
  )
}

export class FetchCatalogCmd extends Command.Service<FetchCatalogCmd>()("scout/FetchCatalog", {
  args: {
    tag: Schema.Literals(["all", "pro", "security"]),
    reqId: Schema.Number
  },
  success: ScoutMessage
}) {
  static readonly layer = this.toLayer(({ tag, reqId }) =>
    Effect.promise(async () => {
      const res = await fetchCatalog(tag)
      return ScoutMessage.CatalogLoaded({ reqId, tag, items: res.items, error: res.error })
    })
  )
}

export class RunHunterCmd extends Command.Service<RunHunterCmd>()("scout/RunHunter", {
  success: ScoutMessage
}) {
  static readonly layer = this.toLayer(() =>
    Effect.promise(async () => {
      const handle = ensureScoutMounted()
      const report: HuntReport = await runCoverageHunt(handle.callTool, {
        steps: defaultHuntPlan(),
        onProgress: (p: {
          readonly nodes: readonly GraphNode[]
          readonly edges: readonly GraphEdge[]
          readonly stepsExecuted: number
          readonly faultsInjected: number
        }) => {
          const lastEdge = p.edges[p.edges.length - 1]
          const control = lastEdge
            ? lastEdge.isFault
              ? "fault"
              : lastEdge.label.startsWith("apply_coupon")
                ? "coupon"
                : lastEdge.label.startsWith("set_billing")
                  ? "billing"
                  : lastEdge.label.startsWith("submit_checkout")
                    ? "submit"
                    : lastEdge.label.includes("security")
                      ? "filter:security"
                      : lastEdge.label.includes("pro")
                        ? "filter:pro"
                        : lastEdge.label.includes("all")
                          ? "filter:all"
                          : null
            : null
          dispatchBridgeMessage(
            ScoutMessage.LiveActivity({
              control,
              banner: lastEdge ? `Exploring: ${lastEdge.label}` : "Exploring preview states..."
            })
          )
          dispatchBridgeMessage(
            ScoutMessage.HuntProgress({
              nodes: [...p.nodes],
              edges: [...p.edges],
              stepsExecuted: p.stepsExecuted,
              faultsInjected: p.faultsInjected
            })
          )
        }
      })

      findingStepsByFp.clear()
      for (const f of report.findings) {
        findingStepsByFp.set(f.fingerprint, f.minimalSteps)
      }
      dispatchBridgeMessage(ScoutMessage.LiveActivity({ control: null, banner: null }))

      return ScoutMessage.HuntFinished({
        durationMs: report.durationMs,
        stepsExecuted: report.stepsExecuted,
        faultsInjected: report.faultsInjected,
        uniqueStates: report.uniqueStates,
        nodes: [...report.nodes],
        edges: [...report.edges],
        findings: report.findings.map(mapFinding)
      })
    })
  )
}

export class RunDiffCmd extends Command.Service<RunDiffCmd>()("scout/RunDiff", {
  success: ScoutMessage
}) {
  static readonly layer = this.toLayer(() =>
    Effect.promise(async () => {
      const candidate = ensureScoutMounted()
      const baseline = createCleanBaselineHandle()
      try {
        const diffPlan = defaultHuntPlan().filter((s) => s.kind !== "fault")
        const report: DifferentialReport = await runDifferentialOracle(
          baseline.callTool,
          candidate.callTool,
          diffPlan
        )
        const rows = report.steps.map((s) => ({
          stepIndex: s.stepIndex,
          label: s.label,
          baselineHash: s.baselineHash,
          candidateHash: s.candidateHash,
          matched: s.matched,
          diffSummary: s.matched
            ? "Identical state"
            : s.diffs.map((d) => `${d.path}: ${JSON.stringify(d.baseline)} vs ${JSON.stringify(d.candidate)}`).join(" · "),
          diffsJson: JSON.stringify(
            {
              step: s.label,
              mainHash: s.baselineHash,
              prHash: s.candidateHash,
              divergences: s.diffs
            },
            null,
            2
          )
        }))
        return ScoutMessage.DiffFinished({
          durationMs: report.durationMs,
          rows,
          firstStep: report.firstDivergenceStep,
          rawSteps: report.rawStepsToDivergence,
          shrunkLabels: report.shrunkDivergenceSteps.map((s) => s.label)
        })
      } finally {
        baseline.dispose()
      }
    })
  )
}

let everystateReady = false

export class RunSpecCmd extends Command.Service<RunSpecCmd>()("scout/RunSpec", {
  success: ScoutMessage
}) {
  static readonly layer = this.toLayer(() =>
    Effect.promise(async () => {
      try {
        if (!everystateReady) {
          const res = await fetch("/everystate.wasm")
          if (!res.ok) {
            return ScoutMessage.SpecFailed({ error: `Failed to load /everystate.wasm (HTTP ${res.status})` })
          }
          await initEverystateWasm(res)
          everystateReady = true
        }
        const handle = ensureScoutMounted()
        const report = await runConformanceHunt(handle.callTool, CHECKOUT_TLA_SPEC, CHECKOUT_CONFORMANCE_PLAN)
        const guided = await runSpecGuidedChaos(handle.callTool, CHECKOUT_TLA_SPEC)

        const nearestSummary = report.nearest.map((n) => {
          const diffs = n.differs
            .map((d) => `${d.var}: spec=${JSON.stringify(d.expected)} vs live=${JSON.stringify(d.observed)}`)
            .join("; ")
          return `${n.action ?? "step"} -> ${diffs}`
        })

        const enabledSummary = report.enabled.slice(0, 6).map((e) => {
          const pairs = Object.entries(e.produces)
            .slice(0, 4)
            .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
            .join(", ")
          return `${e.action}(${pairs})`
        })

        const traceRows = report.trace.map((row) => ({
          index: row.index,
          stepLabel: row.stepLabel,
          action: row.observation.action ?? null,
          jsonLine: JSON.stringify(row.observation),
          isFailing: report.failingLine === row.index
        }))

        const guidedRows = guided.cases.map((c) => {
          const firstNearest = c.liveNearest[0]
          const nearestText = firstNearest
            ? firstNearest.differs
                .map((d) => `${d.var}: spec=${JSON.stringify(d.expected)} vs live=${JSON.stringify(d.observed)}`)
                .join("; ")
            : "all observations conformed to safe Checkout.tla"
          return {
            id: c.id,
            label: c.label,
            violatedName: c.brokenCheck.violatedName,
            modelStates: c.brokenCheck.distinct,
            replayLabels: c.replayedSteps.map((s) => s.label),
            reproducedBug: c.reproducedBug,
            liveStatus: c.liveConformStatus,
            nearestSummary: nearestText
          }
        })

        return ScoutMessage.SpecFinished({
          durationMs: report.durationMs + guided.durationMs,
          checkStatus: report.modelCheck.status,
          distinctStates: report.modelCheck.distinct,
          checkMs: report.modelCheck.durationMs,
          conformStatus: report.status,
          matched: report.matched,
          observations: report.observationsCount,
          failingLine: report.failingLine,
          message: report.message,
          nearestSummary,
          enabledSummary,
          rawSteps: report.rawSteps,
          shrunkLabels: report.shrunkSteps.map((s) => s.label),
          shrinkAttempts: report.shrinkAttempts,
          traceRows,
          guidedRows
        })
      } catch (err) {
        return ScoutMessage.SpecFailed({
          error: err instanceof Error ? err.message : String(err)
        })
      }
    })
  )
}

export class CopyTextCmd extends Command.Service<CopyTextCmd>()("scout/CopyText", {
  args: { text: Schema.String },
  success: ScoutMessage
}) {
  static readonly layer = this.toLayer(({ text }) =>
    Effect.promise(async () => {
      try {
        await navigator.clipboard.writeText(text)
      } catch {}
      await waitMs(1500)
      return ScoutMessage.ClearedCopy()
    })
  )
}

export const BridgeSubscription = Subscription.make(
  "scout-bridge",
  Stream.callback<ScoutMessageType>((queue) =>
    Effect.sync(() => {
      const listener = (msg: ScoutMessageType) => {
        Queue.offerUnsafe(queue, msg)
      }
      bridgeListeners.add(listener)
      return Effect.sync(() => {
        bridgeListeners.delete(listener)
      })
    })
  )
)
