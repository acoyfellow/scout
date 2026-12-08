import { Command, Subscription, UiSchema } from "@effect/ui"
import { Effect, Queue, Schema, Stream } from "effect"
import { mountScoutDiagnostics, type ScoutHandle } from "../../packages/scout/src/index"

export type FilterTag = "all" | "pro" | "security"
export type BillingCycle = "monthly" | "annual"
export type BugKey =
  | "silentPayload"
  | "staleRace"
  | "swallowed500"
  | "doubleSubmit"
  | "serialWaterfall"
  | "mainThreadStall"
  | "idleDomStorm"

const CatalogItemSchema = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  tag: Schema.String,
  priceCents: Schema.Number
})

const WireLogSchema = Schema.Struct({
  id: Schema.Number,
  tool: Schema.String,
  inputSummary: Schema.String,
  outputSummary: Schema.String,
  durationMs: Schema.Number,
  redacted: Schema.Boolean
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
  docsQuadrant: Schema.Literals(["tutorial", "layers", "howto", "reference", "explanation"]),
  docsPlaneFilter: Schema.Literals(["all", "runtime", "frontier", "formal", "static", "mutation"]),
  scanInput: Schema.String,
  scanBusy: Schema.Boolean,
  scanError: Schema.NullOr(Schema.String),
  colorTheme: Schema.Literals(["dark", "light"]),
  docsLoaded: Schema.Boolean,
  bugSilentPayload: Schema.Boolean,
  bugStaleRace: Schema.Boolean,
  bugSwallowed500: Schema.Boolean,
  bugDoubleSubmit: Schema.Boolean,
  bugSerialWaterfall: Schema.Boolean,
  bugMainThreadStall: Schema.Boolean,
  bugIdleDomStorm: Schema.Boolean,
  activeControl: Schema.NullOr(Schema.String),
  liveBanner: Schema.NullOr(Schema.String),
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
  billingCycle: Schema.Literals(["monthly", "annual"]),
  appliedCoupon: Schema.NullOr(Schema.String),
  basePriceCents: Schema.Number,
  uiTotalCents: Schema.Number,
  payloadChargeCents: Schema.Number,
  selectedTag: Schema.Literals(["all", "pro", "security"]),
  renderedTag: Schema.Literals(["all", "pro", "security"]),
  catalogItems: Schema.Array(CatalogItemSchema),
  catalogError: Schema.NullOr(Schema.String),
  submittedOrderCount: Schema.Number,
  connectTab: Schema.Literals(["cli", "mcp", "skill", "auth"]),
  showSdkDrawer: Schema.Boolean,
  copiedKey: Schema.NullOr(Schema.String)
})

export type ScoutModelType = typeof ScoutModel.Type

const isCleanMode = (): boolean => {
  if (typeof window === "undefined") return false
  return new URLSearchParams(window.location.search).get("mode") === "clean"
}

export type DocsQuadrant = "tutorial" | "layers" | "howto" | "reference" | "explanation"

export const docsPathForQuadrant = (q: DocsQuadrant): string =>
  q === "tutorial" ? "/docs" : `/docs/${q}`

export const docsQuadrantFromPath = (): DocsQuadrant => {
  if (typeof window === "undefined") return "tutorial"
  const seg = window.location.pathname.replace(/^\/docs\/?/, "").replace(/\/.*$/, "")
  if (seg === "layers" || seg === "howto" || seg === "reference" || seg === "explanation") return seg
  return "tutorial"
}

const isDocsPath = (): boolean => {
  if (typeof window === "undefined") return false
  return window.location.pathname === "/docs" || window.location.pathname.startsWith("/docs/")
}

export const INITIAL_ITEMS = [
  { id: "edge-cache", name: "Edge Cache Reserve", tag: "pro", priceCents: 1200 },
  { id: "waf-shield", name: "WAF Custom Rules", tag: "security", priceCents: 1800 },
  { id: "logpush", name: "Real-Time Logpush", tag: "pro", priceCents: 900 }
] as const

export const computePrices = (cycle: BillingCycle, coupon: string | null, bugSilentPayload: boolean) => {
  const basePriceCents = cycle === "annual" ? 49000 : 4900
  const discounted = coupon === "SAVE50" ? Math.round(basePriceCents * 0.5) : basePriceCents
  const uiTotalCents = discounted
  const payloadChargeCents = bugSilentPayload && coupon === "SAVE50" ? basePriceCents : discounted
  return { basePriceCents, uiTotalCents, payloadChargeCents }
}

const initialColorTheme = (): "dark" | "light" => {
  if (typeof window === "undefined") return "dark"
  try {
    const attr = document.documentElement.getAttribute("data-theme")
    if (attr === "light" || attr === "dark") return attr
    const saved = localStorage.getItem("scout-theme")
    if (saved === "light" || saved === "dark") return saved
    return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark"
  } catch {
    return "dark"
  }
}

export const initialModel = (): ScoutModelType => {
  const clean = isCleanMode()
  return {
    pageView: isDocsPath() ? "docs" : "arena",
    docsQuadrant: docsQuadrantFromPath(),
    docsPlaneFilter: "all",
    scanInput: "",
    scanBusy: false,
    scanError: null,
    colorTheme: initialColorTheme(),
    docsLoaded: false,
    bugSilentPayload: !clean,
    bugStaleRace: !clean,
    bugSwallowed500: !clean,
    bugDoubleSubmit: !clean,
    bugSerialWaterfall: !clean,
    bugMainThreadStall: !clean,
    bugIdleDomStorm: !clean,
    activeControl: null,
    liveBanner: null,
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
    billingCycle: "monthly",
    appliedCoupon: null,
    basePriceCents: 4900,
    uiTotalCents: 4900,
    payloadChargeCents: 4900,
    selectedTag: "all",
    renderedTag: "all",
    catalogItems: [...INITIAL_ITEMS],
    catalogError: null,
    submittedOrderCount: 0,
    connectTab: "cli",
    showSdkDrawer: false,
    copiedKey: null
  }
}

export const ScoutMessage = UiSchema.TaggedEnum({
  SwitchedPageView: { view: Schema.Literals(["arena", "docs"]) },
  SelectedDocsQuadrant: { quadrant: Schema.Literals(["tutorial", "layers", "howto", "reference", "explanation"]) },
  SelectedDocsPlane: { plane: Schema.Literals(["all", "runtime", "frontier", "formal", "static", "mutation"]) },
  ChangedScanInput: { value: Schema.String },
  SubmittedPublicScan: {},
  PublicScanFailed: { error: Schema.String },
  PublicScanReset: {},
  HistoryRouteSynced: { view: Schema.Literals(["arena", "docs"]), quadrant: Schema.Literals(["tutorial", "layers", "howto", "reference", "explanation"]) },
  ToggledTheme: {},
  DocsReady: {},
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
  SetAllBugs: { enabled: Schema.Boolean },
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
  LiveActivity: { control: Schema.NullOr(Schema.String), banner: Schema.NullOr(Schema.String) },
  LoggedWireCall: {
    id: Schema.Number,
    tool: Schema.String,
    inputSummary: Schema.String,
    outputSummary: Schema.String,
    durationMs: Schema.Number,
    redacted: Schema.Boolean
  },
  SelectedBilling: { cycle: Schema.Literals(["monthly", "annual"]) },
  AppliedCoupon: { code: Schema.String },
  CatalogPending: { tag: Schema.Literals(["all", "pro", "security"]) },
  CatalogLoaded: {
    reqId: Schema.Number,
    tag: Schema.Literals(["all", "pro", "security"]),
    items: Schema.Array(CatalogItemSchema),
    error: Schema.NullOr(Schema.String)
  },
  OrderSubmitted: {},
  ResetCheckout: {},
  ToggledDisclosure: { panel: Schema.Literals(["wire", "bugs", "sdk"]) },
  SelectedConnectTab: { tab: Schema.Literals(["cli", "mcp", "skill", "auth"]) },
  ClickedCopy: { key: Schema.String, text: Schema.String },
  ClearedCopy: {},
  ScoutReady: {}
})

export type ScoutMessageType = typeof ScoutMessage.Type

let latestModel: ScoutModelType = initialModel()
let latestCatalogReqId = 0
let resetEpoch = 0
let inFlightSubmit = false
let scoutHandle: ScoutHandle | null = null
let wireCallSeq = 0
const bridgeListeners = new Set<(msg: ScoutMessageType) => void>()
let cachedDocsModule: typeof import("./docs") | null = null

export const getLoadedDocs = () => cachedDocsModule

export const syncLatestModel = (m: ScoutModelType): void => {
  latestModel = m
}

export const getLatestModel = (): ScoutModelType => latestModel

export const dispatchBridgeMessage = (msg: ScoutMessageType): void => {
  for (const fn of bridgeListeners) fn(msg)
}

const waitMs = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const fetchCatalog = async (tag: FilterTag) => {
  try {
    const res = await fetch(`/api/catalog?tag=${encodeURIComponent(tag)}`)
    if (!res.ok) {
      return {
        items: [] as Array<{ id: string; name: string; tag: string; priceCents: number }>,
        error: latestModel.bugSwallowed500 ? null : `Catalog API returned HTTP ${res.status}`
      }
    }
    const data = (await res.json()) as {
      items?: Array<{ id: string; name: string; tag: string; priceCents: number }>
    }
    return { items: data.items ?? [], error: null as string | null }
  } catch {
    return {
      items: [] as Array<{ id: string; name: string; tag: string; priceCents: number }>,
      error: latestModel.bugSwallowed500 ? null : "Catalog API network failure"
    }
  }
}

export const ensureScoutMounted = (): ScoutHandle => {
  if (scoutHandle) return scoutHandle

  const rawHandle = mountScoutDiagnostics({
    appName: "acme-checkout-preview",
    previewRef: "pr-42.acme-checkout.pages.dev",
    gitSha: "42a9c1f",
    enabled: true,
    getState: () => ({
      billingCycle: latestModel.billingCycle,
      appliedCoupon: latestModel.appliedCoupon,
      uiTotalCents: latestModel.uiTotalCents,
      checkoutPayload: {
        chargeCents: latestModel.payloadChargeCents,
        apiToken: "sk_live_scout_secret_should_redact"
      },
      selectedFilter: latestModel.selectedTag,
      renderedFilterTag: latestModel.renderedTag,
      catalogCount: latestModel.catalogItems.length,
      catalogError: latestModel.catalogError,
      submittedOrderCount: latestModel.submittedOrderCount,
      sessionCookie: "cf_preview_secret_cookie_value"
    }),
    reset: async () => {
      resetEpoch++
      latestCatalogReqId++
      inFlightSubmit = false
      dispatchBridgeMessage(ScoutMessage.ResetCheckout())
      await waitMs(15)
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
              : `Silent billing drift: UI shows $${(ui / 100).toFixed(2)} while submit payload charges $${(payload / 100).toFixed(2)}.`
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
          dispatchBridgeMessage(ScoutMessage.SelectedBilling({ cycle }))
          await waitMs(15)
          return {
            billingCycle: latestModel.billingCycle,
            uiTotalCents: latestModel.uiTotalCents,
            payloadChargeCents: latestModel.payloadChargeCents
          }
        }
      },
      {
        name: "apply_coupon",
        description: "Apply a promo code to the checkout.",
        examples: [{ code: "SAVE50" }],
        run: async (params) => {
          const code = typeof params.code === "string" ? params.code : "SAVE50"
          dispatchBridgeMessage(ScoutMessage.AppliedCoupon({ code }))
          await waitMs(15)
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
          const reqId = ++latestCatalogReqId
          dispatchBridgeMessage(ScoutMessage.CatalogPending({ tag }))
          const res = await fetchCatalog(tag)
          if (myEpoch !== resetEpoch) return { discardedAcrossReset: true }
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
          dispatchBridgeMessage(ScoutMessage.OrderSubmitted())
          await waitMs(15)
          inFlightSubmit = false
          return { submittedOrderCount: latestModel.submittedOrderCount }
        }
      }
    ]
  })

  const summarize = (val: unknown): string => {
    try {
      const s = JSON.stringify(val ?? {})
      return s.length > 72 ? `${s.slice(0, 69)}...` : s
    } catch {
      return "{}"
    }
  }

  scoutHandle = {
    ...rawHandle,
    callTool: async (name, input = {}) => {
      const t0 = performance.now()
      const res = await rawHandle.callTool(name, input)
      const jsonStr = (() => {
        try {
          return JSON.stringify(res)
        } catch {
          return ""
        }
      })()
      dispatchBridgeMessage(
        ScoutMessage.LoggedWireCall({
          id: ++wireCallSeq,
          tool: name,
          inputSummary: summarize(input),
          outputSummary: summarize(res),
          durationMs: Math.max(1, Math.round(performance.now() - t0)),
          redacted: jsonStr.includes("[REDACTED]")
        })
      )
      return res
    }
  }

  return scoutHandle
}

export const BridgeSubscription = Subscription.make(
  "scout-bridge",
  Stream.callback<ScoutMessageType>((queue) =>
    Effect.sync(() => {
      const listener = (msg: ScoutMessageType) => {
        Queue.offerUnsafe(queue, msg)
      }
      bridgeListeners.add(listener)
      const onPageShow = () => {
        Queue.offerUnsafe(queue, ScoutMessage.PublicScanReset())
      }
      const onPopState = () => {
        Queue.offerUnsafe(
          queue,
          ScoutMessage.HistoryRouteSynced({
            view: isDocsPath() ? "docs" : "arena",
            quadrant: docsQuadrantFromPath()
          })
        )
      }
      if (typeof window !== "undefined") {
        window.addEventListener("pageshow", onPageShow)
        window.addEventListener("popstate", onPopState)
      }
      return Effect.sync(() => {
        bridgeListeners.delete(listener)
        if (typeof window !== "undefined") {
          window.removeEventListener("pageshow", onPageShow)
          window.removeEventListener("popstate", onPopState)
        }
      })
    })
  )
)

export class InitScout extends Command.Service<InitScout>()("scout/Init", {
  success: ScoutMessage
}) {
  static readonly layer = this.toLayer(() =>
    Effect.promise(async () => {
      ensureScoutMounted()
      if (isDocsPath() && !cachedDocsModule) {
        cachedDocsModule = await import("./docs")
        return ScoutMessage.DocsReady()
      }
      return ScoutMessage.ScoutReady()
    })
  )
}

export class LoadDocsCmd extends Command.Service<LoadDocsCmd>()("scout/LoadDocs", {
  success: ScoutMessage
}) {
  static readonly layer = this.toLayer(() =>
    Effect.promise(async () => {
      if (!cachedDocsModule) {
        cachedDocsModule = await import("./docs")
      }
      return ScoutMessage.DocsReady()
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
      await waitMs(1200)
      return ScoutMessage.ClearedCopy()
    })
  )
}

const mapPublicScanError = (status: number, rawError?: string): string => {
  if (status === 400 && rawError) return rawError
  if (status === 429) return "Rate limit reached — please wait a minute and try again."
  if (status === 503) return "Live scanner is temporarily unavailable. Try again shortly."
  if (status >= 500) return "Could not reach or scan this URL right now. Verify the site is public and retry."
  return rawError || "Scan could not be completed. Please try again."
}

export class RunPublicScanCmd extends Command.Service<RunPublicScanCmd>()("scout/RunPublicScan", {
  args: { url: Schema.String },
  success: ScoutMessage
}) {
  static readonly layer = this.toLayer(({ url }) =>
    Effect.promise(async () => {
      try {
        const res = await fetch("/api/scan", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ url })
        })
        const data = (await res.json().catch(() => ({}))) as { reportUrl?: string; error?: string }
        if (!res.ok || !data.reportUrl) {
          return ScoutMessage.PublicScanFailed({ error: mapPublicScanError(res.status, data.error) })
        }
        const targetReportUrl = data.reportUrl
        setTimeout(() => {
          window.location.href = targetReportUrl
        }, 0)
        return ScoutMessage.PublicScanReset()
      } catch {
        return ScoutMessage.PublicScanFailed({
          error: "Network error reaching the scanner. Check your connection and retry."
        })
      }
    })
  )
}
