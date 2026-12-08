import type { CheckResult, ConformResult, Observation } from "everystate"
import type { HuntStep, ScoutToolCaller } from "./hunter"

let everystateModule: typeof import("everystate") | null = null

const requireEverystate = (): typeof import("everystate") => {
  if (!everystateModule) {
    throw new Error("Call initEverystateWasm() before running TLA+ conformance checks.")
  }
  return everystateModule
}

export type TlaActionMapping = {
  readonly action: string
  readonly params?: Record<string, unknown> | readonly unknown[]
}

export type TlaSpecBundle = {
  readonly root: string
  readonly modules: Readonly<Record<string, string>>
  readonly config: string
  readonly brokenConfigs?: readonly {
    readonly id: string
    readonly label: string
    readonly config: string
  }[]
  readonly projectState: (diagState: Record<string, unknown>) => Record<string, unknown>
  readonly mapStep: (step: HuntStep, prevWasFault: boolean) => TlaActionMapping | null
  readonly mapTlaActionToSteps?: (actionName: string, state: Readonly<Record<string, string>>) => readonly HuntStep[]
}

export type SpecModelCheckSummary = {
  readonly id: string
  readonly label: string
  readonly durationMs: number
  readonly status: CheckResult["status"]
  readonly violatedName: string | null
  readonly generated: number
  readonly distinct: number
  readonly depth: number
  readonly vars: readonly string[]
  readonly trace: readonly {
    readonly action: string | null
    readonly state: Readonly<Record<string, string>>
  }[]
}

export type ConformObservationRecord = {
  readonly index: number
  readonly stepLabel: string
  readonly observation: Observation
}

export type ConformHuntReport = {
  readonly durationMs: number
  readonly modelCheck: SpecModelCheckSummary
  readonly status: ConformResult["status"]
  readonly observationsCount: number
  readonly matched: number
  readonly failingLine: number | null
  readonly violatedName: string | null
  readonly message: string | null
  readonly failedObservation: Observation | null
  readonly beforeStates: readonly Record<string, unknown>[]
  readonly nearest: readonly {
    readonly action: string | null
    readonly differs: readonly {
      readonly var: string
      readonly observed: unknown
      readonly expected: unknown
    }[]
  }[]
  readonly enabled: readonly {
    readonly action: string
    readonly produces: Record<string, unknown>
    readonly matchesState: boolean
  }[]
  readonly hints: readonly string[]
  readonly trace: readonly ConformObservationRecord[]
  readonly rawSteps: number
  readonly shrunkSteps: readonly HuntStep[]
  readonly shrinkAttempts: number
}

export type GuidedReplayCase = {
  readonly id: string
  readonly label: string
  readonly brokenCheck: SpecModelCheckSummary
  readonly replayedSteps: readonly HuntStep[]
  readonly liveConformStatus: ConformResult["status"]
  readonly liveMatched: number
  readonly liveObservations: number
  readonly liveNearest: ConformHuntReport["nearest"]
  readonly liveEnabled: ConformHuntReport["enabled"]
  readonly liveTrace: readonly Observation[]
  readonly reproducedBug: boolean
}

export type GuidedReplayReport = {
  readonly durationMs: number
  readonly cases: readonly GuidedReplayCase[]
}

export const initEverystateWasm = async (
  source?: WebAssembly.Module | BufferSource | Response | Promise<Response>
): Promise<void> => {
  if (!everystateModule) {
    everystateModule = await import("everystate")
  }
  await everystateModule.init(source)
}

const formatCheckTrace = (
  result: CheckResult,
  vars: readonly string[]
): SpecModelCheckSummary["trace"] =>
  (result.trace ?? []).map((step) => {
    const state: Record<string, string> = {}
    for (let i = 0; i < vars.length; i++) {
      state[vars[i]!] = step.state[i] ?? ""
    }
    return {
      action: step.action ? step.action.name : null,
      state
    }
  })

export const runSpecModelCheck = (
  bundle: Pick<TlaSpecBundle, "root" | "modules">,
  config: string,
  meta: { readonly id: string; readonly label: string }
): SpecModelCheckSummary => {
  const started = performance.now()
  const { result, model } = requireEverystate().check({
    root: bundle.root,
    modules: { ...bundle.modules },
    config
  })
  const vars = model.vars.map((v) => v.name)
  return {
    id: meta.id,
    label: meta.label,
    durationMs: Math.max(1, Math.round(performance.now() - started)),
    status: result.status,
    violatedName: result.name ?? null,
    generated: result.generated,
    distinct: result.distinct,
    depth: result.depth,
    vars,
    trace: formatCheckTrace(result, vars)
  }
}

const readDiagState = async (call: ScoutToolCaller): Promise<Record<string, unknown>> => {
  const res = await call("diag_state")
  return (res.state as Record<string, unknown>) ?? {}
}

const executeScoutStep = async (call: ScoutToolCaller, step: HuntStep): Promise<void> => {
  if (step.kind === "fault") {
    await call("diag_fault", step.rule)
    return
  }
  if (step.kind === "concurrent") {
    await Promise.all(
      step.calls.map((c) => call("diag_action", { name: c.name, params: c.params }))
    )
    return
  }
  await call("diag_action", { name: step.name, params: step.params })
}

const collectObservations = async (
  call: ScoutToolCaller,
  bundle: TlaSpecBundle,
  steps: readonly HuntStep[]
): Promise<{
  readonly records: readonly ConformObservationRecord[]
  readonly observations: readonly Observation[]
}> => {
  await call("diag_action", { name: "__reset__" })
  const initialState = bundle.projectState(await readDiagState(call))
  const records: ConformObservationRecord[] = [
    {
      index: 1,
      stepLabel: "Init",
      observation: { action: null, state: initialState }
    }
  ]

  let pendingFault = false
  for (const step of steps) {
    await executeScoutStep(call, step)
    if (step.kind === "fault") {
      pendingFault = true
      continue
    }
    const mapped = bundle.mapStep(step, pendingFault)
    pendingFault = false
    if (!mapped) continue
    const projected = bundle.projectState(await readDiagState(call))
    const obs: Observation =
      mapped.params !== undefined
        ? {
            action: mapped.action,
            params: Array.isArray(mapped.params) ? [...mapped.params] : { ...mapped.params },
            state: projected
          }
        : {
            action: mapped.action,
            state: projected
          }
    records.push({
      index: records.length + 1,
      stepLabel: step.label,
      observation: obs
    })
  }

  return {
    records,
    observations: records.map((r) => r.observation)
  }
}

const checkObservationsAgainstSpec = (
  bundle: TlaSpecBundle,
  observations: readonly Observation[]
): ConformResult =>
  requireEverystate().conform({
    root: bundle.root,
    modules: { ...bundle.modules },
    config: bundle.config,
    trace: [...observations],
    hidden: 0,
    stutter: false
  })

const mismatchSignature = (res: ConformResult): string => {
  const action = res.failed?.observation?.action ?? "any"
  const vars = (res.nearest?.[0]?.differs ?? [])
    .map((d) => d.var)
    .sort()
    .join(",")
  return `${res.status}:${action}:${vars}`
}

const shrinkNonConformingSteps = async (
  call: ScoutToolCaller,
  bundle: TlaSpecBundle,
  steps: readonly HuntStep[],
  targetSignature: string
): Promise<{ readonly minimal: readonly HuntStep[]; readonly attempts: number }> => {
  let current = [...steps]
  let attempts = 0

  const stillFails = async (candidate: readonly HuntStep[]): Promise<boolean> => {
    attempts++
    const { observations } = await collectObservations(call, bundle, candidate)
    const res = checkObservationsAgainstSpec(bundle, observations)
    return res.status !== "conforms" && mismatchSignature(res) === targetSignature
  }

  for (let i = 0; i < current.length; i++) {
    const single = [current[i]!]
    if (await stillFails(single)) {
      return { minimal: single, attempts }
    }
  }

  let changed = true
  while (changed && current.length > 1) {
    changed = false
    for (let i = 0; i < current.length; i++) {
      const next = current.filter((_, idx) => idx !== i)
      if (next.length === 0) continue
      if (await stillFails(next)) {
        current = next
        changed = true
        break
      }
    }
  }

  return { minimal: current, attempts }
}

export const runConformanceHunt = async (
  call: ScoutToolCaller,
  bundle: TlaSpecBundle,
  steps: readonly HuntStep[]
): Promise<ConformHuntReport> => {
  await initEverystateWasm()
  const started = performance.now()
  const modelCheck = runSpecModelCheck(bundle, bundle.config, {
    id: "safe",
    label: `${bundle.root} (safe spec)`
  })

  const { records, observations } = await collectObservations(call, bundle, steps)
  const conformResult = checkObservationsAgainstSpec(bundle, observations)

  let shrunkSteps: readonly HuntStep[] = []
  let shrinkAttempts = 0
  if (conformResult.status !== "conforms" && steps.length > 0) {
    const targetSig = mismatchSignature(conformResult)
    const shrunk = await shrinkNonConformingSteps(call, bundle, steps, targetSig)
    shrunkSteps = shrunk.minimal
    shrinkAttempts = shrunk.attempts
  }

  await call("diag_action", { name: "__reset__" })

  return {
    durationMs: Math.max(1, Math.round(performance.now() - started)),
    modelCheck,
    status: conformResult.status,
    observationsCount: conformResult.observations,
    matched: conformResult.matched,
    failingLine: conformResult.line ?? conformResult.failed?.line ?? null,
    violatedName: conformResult.name ?? null,
    message: conformResult.message ?? null,
    failedObservation: conformResult.failed?.observation ?? null,
    beforeStates: conformResult.before ?? [],
    nearest: conformResult.nearest ?? [],
    enabled: conformResult.enabled ?? [],
    hints: conformResult.hints ?? [],
    trace: records,
    rawSteps: steps.length,
    shrunkSteps,
    shrinkAttempts
  }
}

export const runSpecGuidedChaos = async (
  call: ScoutToolCaller,
  bundle: TlaSpecBundle
): Promise<GuidedReplayReport> => {
  await initEverystateWasm()
  const started = performance.now()
  const cases: GuidedReplayCase[] = []
  const brokenConfigs = bundle.brokenConfigs ?? []

  for (const broken of brokenConfigs) {
    const brokenCheck = runSpecModelCheck(bundle, broken.config, {
      id: broken.id,
      label: broken.label
    })
    const replayedSteps: HuntStep[] = []
    if (bundle.mapTlaActionToSteps && brokenCheck.trace.length > 1) {
      for (let i = 1; i < brokenCheck.trace.length; i++) {
        const entry = brokenCheck.trace[i]!
        if (!entry.action) continue
        replayedSteps.push(...bundle.mapTlaActionToSteps(entry.action, entry.state))
      }
    }

    const { observations } = await collectObservations(call, bundle, replayedSteps)
    const liveResult = checkObservationsAgainstSpec(bundle, observations)
    cases.push({
      id: broken.id,
      label: broken.label,
      brokenCheck,
      replayedSteps,
      liveConformStatus: liveResult.status,
      liveMatched: liveResult.matched,
      liveObservations: liveResult.observations,
      liveNearest: liveResult.nearest ?? [],
      liveEnabled: liveResult.enabled ?? [],
      liveTrace: observations,
      reproducedBug: liveResult.status !== "conforms"
    })
  }

  await call("diag_action", { name: "__reset__" })
  return {
    durationMs: Math.max(1, Math.round(performance.now() - started)),
    cases
  }
}

export const CHECKOUT_TLA_SOURCE = `---- MODULE Checkout ----
EXTENDS Naturals

CONSTANTS
  Idempotent,
  CheckPayload,
  MaxOrders

VARIABLES
  cycle,
  coupon,
  uiTotal,
  payloadTotal,
  selectedTag,
  renderedTag,
  orders,
  errorShown

vars == <<cycle, coupon, uiTotal, payloadTotal, selectedTag, renderedTag, orders, errorShown>>

ExpectedTotal(c, cp) ==
  IF c = "monthly" THEN
    IF cp = "SAVE50" THEN 2450 ELSE 4900
  ELSE
    IF cp = "SAVE50" THEN 24500 ELSE 49000

Init ==
  /\\ cycle = "monthly"
  /\\ coupon = "none"
  /\\ uiTotal = 4900
  /\\ payloadTotal = 4900
  /\\ selectedTag = "all"
  /\\ renderedTag = "all"
  /\\ orders = 0
  /\\ errorShown = FALSE

ApplyCoupon ==
  /\\ coupon' = "SAVE50"
  /\\ uiTotal' = ExpectedTotal(cycle, "SAVE50")
  /\\ payloadTotal' = IF CheckPayload THEN ExpectedTotal(cycle, "SAVE50") ELSE payloadTotal
  /\\ UNCHANGED <<cycle, selectedTag, renderedTag, orders, errorShown>>

SetBilling(c) ==
  /\\ c \\in {"monthly", "annual"}
  /\\ cycle' = c
  /\\ uiTotal' = ExpectedTotal(c, coupon)
  /\\ payloadTotal' = IF CheckPayload THEN ExpectedTotal(c, coupon) ELSE payloadTotal
  /\\ UNCHANGED <<coupon, selectedTag, renderedTag, orders, errorShown>>

FilterCatalog(t) ==
  /\\ t \\in {"all", "pro", "security"}
  /\\ selectedTag' = t
  /\\ renderedTag' = t
  /\\ errorShown' = FALSE
  /\\ UNCHANGED <<cycle, coupon, uiTotal, payloadTotal, orders>>

FilterCatalogFault(t) ==
  /\\ t \\in {"all", "pro", "security"}
  /\\ selectedTag' = t
  /\\ renderedTag' = t
  /\\ errorShown' = TRUE
  /\\ UNCHANGED <<cycle, coupon, uiTotal, payloadTotal, orders>>

SubmitOrder ==
  /\\ orders < MaxOrders
  /\\ orders' = IF Idempotent /\\ orders >= 1 THEN orders ELSE orders + 1
  /\\ UNCHANGED <<cycle, coupon, uiTotal, payloadTotal, selectedTag, renderedTag, errorShown>>

Next ==
  \\/ ApplyCoupon
  \\/ \\E c \\in {"monthly", "annual"} : SetBilling(c)
  \\/ \\E t \\in {"all", "pro", "security"} : FilterCatalog(t)
  \\/ \\E t \\in {"all", "pro", "security"} : FilterCatalogFault(t)
  \\/ SubmitOrder

Spec == Init /\\ [][Next]_vars

TypeOK ==
  /\\ cycle \\in {"monthly", "annual"}
  /\\ coupon \\in {"none", "SAVE50"}
  /\\ selectedTag \\in {"all", "pro", "security"}
  /\\ renderedTag \\in {"all", "pro", "security"}
  /\\ orders \\in 0..MaxOrders
  /\\ errorShown \\in BOOLEAN

PayloadMatchesUI == payloadTotal = uiTotal
FilterMatchesRendered == renderedTag = selectedTag
ChargedAtMostOnce == orders <= 1
====
`

export const CHECKOUT_SAFE_CFG = `SPECIFICATION Spec
CONSTANTS
  Idempotent = TRUE
  CheckPayload = TRUE
  MaxOrders = 3
INVARIANTS TypeOK PayloadMatchesUI FilterMatchesRendered ChargedAtMostOnce
CHECK_DEADLOCK FALSE
`

export const CHECKOUT_BROKEN_IDEMPOTENCY_CFG = `SPECIFICATION Spec
CONSTANTS
  Idempotent = FALSE
  CheckPayload = TRUE
  MaxOrders = 3
INVARIANTS TypeOK ChargedAtMostOnce
CHECK_DEADLOCK FALSE
`

export const CHECKOUT_BROKEN_PAYLOAD_CFG = `SPECIFICATION Spec
CONSTANTS
  Idempotent = TRUE
  CheckPayload = FALSE
  MaxOrders = 3
INVARIANTS TypeOK PayloadMatchesUI
CHECK_DEADLOCK FALSE
`

const stripTlaQuotes = (raw: string | undefined, fallback: string): string => {
  if (!raw) return fallback
  return raw.replace(/^"|"$/g, "")
}

export const CHECKOUT_CONFORMANCE_PLAN: readonly HuntStep[] = [
  { kind: "action", name: "set_billing", params: { cycle: "annual" }, label: "set_billing(annual)" },
  { kind: "action", name: "apply_coupon", params: { code: "SAVE50" }, label: "apply_coupon(SAVE50)" },
  {
    kind: "fault",
    rule: { match: "/api/catalog?tag=pro", delayMs: 90, once: true },
    label: "fault(delay 90ms on tag=pro)"
  },
  {
    kind: "concurrent",
    calls: [
      { name: "select_filter", params: { tag: "pro" } },
      { name: "select_filter", params: { tag: "security" } }
    ],
    label: "concurrent(select_filter(pro) + select_filter(security))"
  },
  {
    kind: "fault",
    rule: { match: "/api/catalog", status: 500, once: true },
    label: "fault(HTTP 500 on /api/catalog)"
  },
  { kind: "action", name: "select_filter", params: { tag: "pro" }, label: "select_filter(pro)" },
  {
    kind: "concurrent",
    calls: [
      { name: "submit_checkout", params: {} },
      { name: "submit_checkout", params: {} }
    ],
    label: "concurrent(submit_checkout x2)"
  }
]

export const CHECKOUT_TLA_SPEC: TlaSpecBundle = {
  root: "Checkout",
  modules: { Checkout: CHECKOUT_TLA_SOURCE },
  config: CHECKOUT_SAFE_CFG,
  brokenConfigs: [
    {
      id: "broken-idempotency",
      label: "Idempotent = FALSE -> ChargedAtMostOnce",
      config: CHECKOUT_BROKEN_IDEMPOTENCY_CFG
    },
    {
      id: "broken-payload",
      label: "CheckPayload = FALSE -> PayloadMatchesUI",
      config: CHECKOUT_BROKEN_PAYLOAD_CFG
    }
  ],
  projectState: (state) => {
    const payload = (state.checkoutPayload as Record<string, unknown> | undefined) ?? {}
    const couponRaw = state.appliedCoupon
    return {
      cycle: typeof state.billingCycle === "string" ? state.billingCycle : "monthly",
      coupon: typeof couponRaw === "string" && couponRaw.length > 0 ? couponRaw : "none",
      uiTotal: typeof state.uiTotalCents === "number" ? state.uiTotalCents : 4900,
      payloadTotal: typeof payload.chargeCents === "number" ? payload.chargeCents : 4900,
      selectedTag: typeof state.selectedFilter === "string" ? state.selectedFilter : "all",
      renderedTag: typeof state.renderedFilterTag === "string" ? state.renderedFilterTag : "all",
      orders: typeof state.submittedOrderCount === "number" ? state.submittedOrderCount : 0,
      errorShown: typeof state.catalogError === "string" && state.catalogError.length > 0
    }
  },
  mapStep: (step, prevWasFault) => {
    if (step.kind === "action") {
      if (step.name === "apply_coupon") {
        return { action: "ApplyCoupon" }
      }
      if (step.name === "set_billing") {
        return { action: "SetBilling", params: { c: step.params.cycle === "annual" ? "annual" : "monthly" } }
      }
      if (step.name === "select_filter") {
        const tag = typeof step.params.tag === "string" ? step.params.tag : "all"
        return {
          action: prevWasFault ? "FilterCatalogFault" : "FilterCatalog",
          params: { t: tag }
        }
      }
      if (step.name === "submit_checkout") {
        return { action: "SubmitOrder" }
      }
      return null
    }
    if (step.kind === "concurrent") {
      const names = step.calls.map((c) => c.name)
      if (names.every((n) => n === "submit_checkout")) {
        return { action: "SubmitOrder" }
      }
      if (names.every((n) => n === "select_filter")) {
        const last = step.calls[step.calls.length - 1]
        const tag = typeof last?.params.tag === "string" ? last.params.tag : "all"
        return { action: "FilterCatalog", params: { t: tag } }
      }
    }
    return null
  },
  mapTlaActionToSteps: (actionName, state) => {
    if (actionName === "ApplyCoupon") {
      return [{ kind: "action", name: "apply_coupon", params: { code: "SAVE50" }, label: "apply_coupon(SAVE50)" }]
    }
    if (actionName === "SetBilling") {
      const cycle = stripTlaQuotes(state.cycle, "annual")
      return [{ kind: "action", name: "set_billing", params: { cycle }, label: `set_billing(${cycle})` }]
    }
    if (actionName === "FilterCatalog") {
      const tag = stripTlaQuotes(state.selectedTag, "pro")
      return [{ kind: "action", name: "select_filter", params: { tag }, label: `select_filter(${tag})` }]
    }
    if (actionName === "FilterCatalogFault") {
      const tag = stripTlaQuotes(state.selectedTag, "pro")
      return [
        {
          kind: "fault",
          rule: { match: "/api/catalog", status: 500, once: true },
          label: "fault(HTTP 500 on /api/catalog)"
        },
        { kind: "action", name: "select_filter", params: { tag }, label: `select_filter(${tag})` }
      ]
    }
    if (actionName === "SubmitOrder") {
      return [
        {
          kind: "concurrent",
          calls: [
            { name: "submit_checkout", params: {} },
            { name: "submit_checkout", params: {} }
          ],
          label: "concurrent(submit_checkout x2)"
        }
      ]
    }
    return []
  }
}
