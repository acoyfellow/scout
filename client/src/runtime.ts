import { Command, Subscription, UiSchema } from "@effect/ui"
import { Effect, Queue, Schema, Stream } from "effect"
import {
  mountScoutDiagnostics,
  type ScoutHandle,
  type ScoutInvariantResult,
  type ScoutToolCallLog
} from "../../packages/scout/src/index"

export const CatalogItem = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  tag: Schema.String,
  priceCents: Schema.Number
})
export type CatalogItem = typeof CatalogItem.Type

export const FilterTag = Schema.Literals(["all", "pro", "security"])
export type FilterTag = typeof FilterTag.Type

export const InvariantView = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  severity: Schema.Literals(["critical", "high", "medium", "low"]),
  ok: Schema.Boolean,
  expected: Schema.String,
  actual: Schema.String,
  detail: Schema.String
})
export type InvariantView = typeof InvariantView.Type

export const TraceEntry = Schema.Struct({
  id: Schema.Number,
  tool: Schema.String,
  inputJson: Schema.String,
  outputJson: Schema.String,
  durationMs: Schema.Number,
  ok: Schema.Boolean
})
export type TraceEntry = typeof TraceEntry.Type

export const ScoutModel = Schema.Struct({
  bugSilentPayload: Schema.Boolean,
  bugApi500: Schema.Boolean,
  bugOverflow: Schema.Boolean,
  promoInput: Schema.String,
  appliedCoupon: Schema.NullOr(Schema.String),
  basePriceCents: Schema.Number,
  uiTotalCents: Schema.Number,
  payloadChargeCents: Schema.Number,
  selectedTag: FilterTag,
  catalogItems: Schema.Array(CatalogItem),
  catalogLoading: Schema.Boolean,
  scoutRunning: Schema.Boolean,
  sweepMs: Schema.NullOr(Schema.Number),
  invariants: Schema.Array(InvariantView),
  traces: Schema.Array(TraceEntry),
  selectedTraceId: Schema.NullOr(Schema.Number),
  ticketMarkdown: Schema.String,
  copiedKey: Schema.NullOr(Schema.String),
  mountedHosts: Schema.Array(Schema.String)
})
export type ScoutModel = typeof ScoutModel.Type

export const INITIAL_MODEL: ScoutModel = {
  bugSilentPayload: true,
  bugApi500: true,
  bugOverflow: true,
  promoInput: "SAVE50",
  appliedCoupon: null,
  basePriceCents: 4900,
  uiTotalCents: 4900,
  payloadChargeCents: 4900,
  selectedTag: "all",
  catalogItems: [],
  catalogLoading: false,
  scoutRunning: false,
  sweepMs: null,
  invariants: [],
  traces: [],
  selectedTraceId: null,
  ticketMarkdown: "",
  copiedKey: null,
  mountedHosts: []
}

export const ScoutMessage = UiSchema.TaggedEnum({
  InitializedHosts: { hosts: Schema.Array(Schema.String) },
  ToggledBug: { bug: Schema.Literals(["silentPayload", "api500", "overflow"]) },
  UpdatedPromoInput: { value: Schema.String },
  AppliedCoupon: { code: Schema.String },
  SelectedFilter: { tag: FilterTag },
  LoadedCatalog: { items: Schema.Array(CatalogItem) },
  ResetPreview: {},
  ClickedRunSweep: {},
  FinishedSweep: {
    sweepMs: Schema.Number,
    invariants: Schema.Array(InvariantView),
    traces: Schema.Array(TraceEntry),
    ticketMarkdown: Schema.String
  },
  ClickedInvokeTool: { tool: Schema.String },
  FinishedToolCall: {
    trace: TraceEntry,
    invariants: Schema.Array(InvariantView),
    ticketMarkdown: Schema.NullOr(Schema.String)
  },
  SelectedTrace: { id: Schema.Number },
  ClickedCopy: { key: Schema.String, text: Schema.String },
  ClearedCopy: {}
})
export type ScoutMessage = typeof ScoutMessage.Type

let latestModel: ScoutModel = INITIAL_MODEL
let scoutHandle: ScoutHandle | null = null

export const syncLiveModel = (model: ScoutModel): void => {
  latestModel = model
}

const dispatchBridgeMessage = (msg: ScoutMessage): void => {
  if (typeof window === "undefined") return
  window.dispatchEvent(new CustomEvent("scout:bridge-msg", { detail: msg }))
}

const waitFrames = (ms = 80): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

export const ensureScoutMounted = (): ScoutHandle => {
  if (scoutHandle) return scoutHandle
  scoutHandle = mountScoutDiagnostics({
    appName: "acme-checkout-preview",
    previewRef: "pr-42.acme-checkout.pages.dev",
    gitSha: "42a9c1f",
    enabled: true,
    checkOverflowElement: () =>
      typeof document !== "undefined" ? document.getElementById("preview-frame") : null,
    getState: () => ({
      route: "/checkout",
      sessionId: "demo-preview-session",
      authCookie: "demo-cookie-value",
      appliedCoupon: latestModel.appliedCoupon,
      basePriceCents: latestModel.basePriceCents,
      uiTotalCents: latestModel.uiTotalCents,
      checkoutPayload: {
        plan: "pro-workspace",
        chargeCents: latestModel.payloadChargeCents
      },
      selectedFilter: latestModel.selectedTag,
      visibleAddonsCount: latestModel.catalogItems.length,
      injectedBugs: {
        silentPayload: latestModel.bugSilentPayload,
        api500: latestModel.bugApi500,
        overflow: latestModel.bugOverflow
      }
    }),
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
              ? "UI total and payment payload are in sync."
              : `Silent billing bug: UI shows $${(ui / 100).toFixed(2)} but submit payload still charges $${(payload / 100).toFixed(2)}.`
          }
        }
      }
    ],
    actions: [
      {
        name: "apply_coupon",
        description: "Apply a promo code (e.g. SAVE50) on the live checkout preview.",
        run: async (params) => {
          const code = typeof params.code === "string" && params.code.trim() ? params.code.trim() : "SAVE50"
          dispatchBridgeMessage(ScoutMessage.AppliedCoupon({ code }))
          await waitFrames(60)
          return {
            appliedCoupon: latestModel.appliedCoupon,
            uiTotalCents: latestModel.uiTotalCents,
            payloadChargeCents: latestModel.payloadChargeCents
          }
        }
      },
      {
        name: "select_filter",
        description: "Switch the add-on filter (all, pro, security) and wait for /api/catalog.",
        run: async (params) => {
          const raw = typeof params.tag === "string" ? params.tag : "pro"
          const tag: FilterTag = raw === "pro" || raw === "security" ? raw : "all"
          dispatchBridgeMessage(ScoutMessage.SelectedFilter({ tag }))
          await waitFrames(180)
          return {
            selectedFilter: latestModel.selectedTag,
            visibleAddonsCount: latestModel.catalogItems.length
          }
        }
      },
      {
        name: "reset_preview",
        description: "Reset coupon, filter, and telemetry back to clean initial preview state.",
        run: async () => {
          scoutHandle?.clearTelemetry()
          dispatchBridgeMessage(ScoutMessage.ResetPreview())
          await waitFrames(100)
          return { reset: true }
        }
      }
    ]
  })
  return scoutHandle
}

const toInvariantViews = (raw: Record<string, unknown>): readonly InvariantView[] => {
  const checks = Array.isArray(raw.checks) ? (raw.checks as ScoutInvariantResult[]) : []
  return checks.map((c) => ({
    id: c.id,
    title: c.title,
    severity: c.severity,
    ok: c.ok,
    expected: c.expected,
    actual: c.actual,
    detail: c.detail
  }))
}

const toTraceEntry = (log: ScoutToolCallLog): TraceEntry => {
  const out = log.output
  const ok =
    typeof out.ok === "boolean"
      ? out.ok
      : typeof out.failingCount === "number"
        ? out.failingCount === 0
        : !("error" in out)
  return {
    id: log.id,
    tool: log.tool,
    inputJson: JSON.stringify(log.input),
    outputJson: JSON.stringify(out, null, 2),
    durationMs: log.durationMs,
    ok
  }
}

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

export class LoadCatalog extends Command.Service<LoadCatalog>()("scout/LoadCatalog", {
  args: { tag: FilterTag, failApi500: Schema.Boolean },
  success: ScoutMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(({ tag, failApi500 }) =>
    Effect.tryPromise({
      try: async () => {
        ensureScoutMounted()
        const failFlag = failApi500 ? "1" : "0"
        const res = await fetch(`/api/catalog?tag=${encodeURIComponent(tag)}&fail=${failFlag}`)
        if (!res.ok) {
          return [] as CatalogItem[]
        }
        const data = (await res.json()) as { items?: CatalogItem[] }
        return Array.isArray(data.items) ? data.items : []
      },
      catch: () => [] as CatalogItem[]
    }).pipe(
      Effect.map((items) => ScoutMessage.LoadedCatalog({ items })),
      Effect.catch(() => Effect.succeed(ScoutMessage.LoadedCatalog({ items: [] })))
    )
  )
}

export class RunWebMcpTool extends Command.Service<RunWebMcpTool>()("scout/RunWebMcpTool", {
  args: { tool: Schema.String },
  success: ScoutMessage
}) {
  static readonly layer = this.toLayer(({ tool }) =>
    Effect.promise(async () => {
      const handle = ensureScoutMounted()
      const input =
        tool === "diag_action"
          ? { name: "apply_coupon", params: { code: "SAVE50" } }
          : {}
      const output = await handle.callTool(tool, input)
      const calls = handle.getRecentCalls()
      const latest = calls[calls.length - 1]
      const invRaw = await handle.callTool("diag_invariants", {})
      const ticketMarkdown =
        tool === "diag_repro_ticket" && typeof output.markdown === "string"
          ? output.markdown
          : null
      const trace: TraceEntry = latest
        ? toTraceEntry(latest)
        : {
            id: Date.now(),
            tool,
            inputJson: JSON.stringify(input),
            outputJson: JSON.stringify(output, null, 2),
            durationMs: 1,
            ok: true
          }
      return ScoutMessage.FinishedToolCall({
        trace,
        invariants: toInvariantViews(invRaw),
        ticketMarkdown
      })
    })
  )
}

export class RunFullScoutSweep extends Command.Service<RunFullScoutSweep>()("scout/RunFullScoutSweep", {
  success: ScoutMessage,
  mode: "switch"
}) {
  static readonly layer = this.toLayer(() =>
    Effect.promise(async () => {
      const handle = ensureScoutMounted()
      handle.clearTelemetry()
      const started = performance.now()
      await handle.callTool("diag_action", { name: "apply_coupon", params: { code: "SAVE50" } })
      await handle.callTool("diag_action", { name: "select_filter", params: { tag: "pro" } })
      const invRaw = await handle.callTool("diag_invariants", {})
      await handle.callTool("diag_health", {})
      const ticketRaw = await handle.callTool("diag_repro_ticket", {})
      const sweepMs = Math.max(1, Math.round(performance.now() - started))
      const traces = handle.getRecentCalls().map(toTraceEntry)
      return ScoutMessage.FinishedSweep({
        sweepMs,
        invariants: toInvariantViews(invRaw),
        traces,
        ticketMarkdown: typeof ticketRaw.markdown === "string" ? ticketRaw.markdown : ""
      })
    })
  )
}

export class CopyText extends Command.Service<CopyText>()("scout/CopyText", {
  args: { text: Schema.String },
  success: ScoutMessage
}) {
  static readonly layer = this.toLayer(({ text }) =>
    Effect.promise(async () => {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(text).catch(() => {})
      }
      await new Promise((r) => setTimeout(r, 1400))
      return ScoutMessage.ClearedCopy()
    })
  )
}

export const scoutBridgeSubscription = Subscription.make(
  "scout-bridge",
  Stream.callback<ScoutMessage>((queue) =>
    Effect.sync(() => {
      const listener = (event: Event) => {
        const custom = event as CustomEvent<ScoutMessage>
        if (custom.detail) {
          Queue.offerUnsafe(queue, custom.detail)
        }
      }
      if (typeof window !== "undefined") {
        window.addEventListener("scout:bridge-msg", listener)
      }
      return Effect.sync(() => {
        if (typeof window !== "undefined") {
          window.removeEventListener("scout:bridge-msg", listener)
        }
      })
    })
  )
)
