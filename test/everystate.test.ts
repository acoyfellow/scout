import { beforeAll, describe, expect, it } from "vitest"
import { mountScoutDiagnostics } from "../packages/scout/src/index"
import {
  CHECKOUT_BROKEN_IDEMPOTENCY_CFG,
  CHECKOUT_BROKEN_PAYLOAD_CFG,
  CHECKOUT_CONFORMANCE_PLAN,
  CHECKOUT_SAFE_CFG,
  CHECKOUT_TLA_SPEC,
  initEverystateWasm,
  runConformanceHunt,
  runSpecGuidedChaos,
  runSpecModelCheck
} from "../packages/scout/src/everystate"

type BugFlags = {
  silentPayload: boolean
  staleRace: boolean
  swallowed500: boolean
  doubleSubmit: boolean
}

const makeCheckoutHarness = (bugs: BugFlags) => {
  let billingCycle: "monthly" | "annual" = "monthly"
  let appliedCoupon: string | null = null
  let selectedTag: "all" | "pro" | "security" = "all"
  let renderedTag: "all" | "pro" | "security" = "all"
  let catalogError: string | null = null
  let submittedOrderCount = 0
  let nextFault500 = false
  let nextDelayTag: string | null = null
  let seq = 0
  let submitting = false

  const baseFor = (cycle: "monthly" | "annual") => (cycle === "annual" ? 49000 : 4900)
  const uiTotal = () => {
    const base = baseFor(billingCycle)
    return appliedCoupon === "SAVE50" ? Math.round(base / 2) : base
  }
  const payloadTotal = () => {
    if (bugs.silentPayload && appliedCoupon === "SAVE50") {
      return baseFor(billingCycle)
    }
    return uiTotal()
  }

  const handle = mountScoutDiagnostics({
    appName: "test-checkout",
    previewRef: "test-preview.local",
    enabled: true,
    getState: () => ({
      billingCycle,
      appliedCoupon,
      uiTotalCents: uiTotal(),
      checkoutPayload: { chargeCents: payloadTotal() },
      selectedFilter: selectedTag,
      renderedFilterTag: renderedTag,
      catalogError,
      submittedOrderCount
    }),
    reset: () => {
      billingCycle = "monthly"
      appliedCoupon = null
      selectedTag = "all"
      renderedTag = "all"
      catalogError = null
      submittedOrderCount = 0
      nextFault500 = false
      nextDelayTag = null
      seq++
      submitting = false
    },
    actions: [
      {
        name: "set_billing",
        description: "Switch billing cycle",
        run: (params) => {
          billingCycle = params.cycle === "annual" ? "annual" : "monthly"
          return { billingCycle }
        }
      },
      {
        name: "apply_coupon",
        description: "Apply SAVE50 coupon",
        run: (params) => {
          appliedCoupon = params.code === "SAVE50" ? "SAVE50" : null
          return { appliedCoupon }
        }
      },
      {
        name: "select_filter",
        description: "Filter catalog",
        run: async (params) => {
          const raw = typeof params.tag === "string" ? params.tag : "all"
          const tag = raw === "pro" || raw === "security" ? raw : "all"
          selectedTag = tag
          const mySeq = ++seq
          const delayed = nextDelayTag === tag
          if (delayed) {
            nextDelayTag = null
            await new Promise((r) => setTimeout(r, 20))
          } else {
            await new Promise((r) => setTimeout(r, 2))
          }
          if (nextFault500) {
            nextFault500 = false
            catalogError = bugs.swallowed500 ? null : "HTTP 500"
            renderedTag = tag
            return { error: catalogError }
          }
          if (!bugs.staleRace && mySeq !== seq) {
            return { ignored: true }
          }
          catalogError = null
          renderedTag = tag
          return { tag }
        }
      },
      {
        name: "submit_checkout",
        description: "Submit order",
        run: async () => {
          if (!bugs.doubleSubmit && (submitting || submittedOrderCount >= 1)) {
            return { deduplicated: true }
          }
          submitting = true
          await new Promise((r) => setTimeout(r, 5))
          submittedOrderCount += 1
          submitting = false
          return { submittedOrderCount }
        }
      }
    ]
  })

  const call = async (name: string, input: Record<string, unknown> = {}) => {
    if (name === "diag_fault") {
      if (input.status === 500) nextFault500 = true
      if (typeof input.match === "string" && input.match.includes("tag=pro") && typeof input.delayMs === "number") {
        nextDelayTag = "pro"
      }
      return { ok: true }
    }
    return handle.callTool(name, input)
  }

  return { handle, call }
}

describe("scout + everystate TLA+ integration", () => {
  beforeAll(async () => {
    await initEverystateWasm()
  })

  it("model-checks Checkout.tla safe config and finds counterexamples on broken configs", () => {
    const safe = runSpecModelCheck(CHECKOUT_TLA_SPEC, CHECKOUT_SAFE_CFG, {
      id: "safe",
      label: "safe"
    })
    expect(safe.status).toBe("ok")
    expect(safe.distinct).toBeGreaterThan(20)

    const brokenIdem = runSpecModelCheck(CHECKOUT_TLA_SPEC, CHECKOUT_BROKEN_IDEMPOTENCY_CFG, {
      id: "idem",
      label: "broken idempotency"
    })
    expect(brokenIdem.status).toBe("invariant")
    expect(brokenIdem.violatedName).toBe("ChargedAtMostOnce")
    expect(brokenIdem.trace.length).toBeGreaterThanOrEqual(3)

    const brokenPayload = runSpecModelCheck(CHECKOUT_TLA_SPEC, CHECKOUT_BROKEN_PAYLOAD_CFG, {
      id: "payload",
      label: "broken payload"
    })
    expect(brokenPayload.status).toBe("invariant")
    expect(brokenPayload.violatedName).toBe("PayloadMatchesUI")
    expect(brokenPayload.trace.length).toBeGreaterThanOrEqual(2)
  })

  it("conforms 100% when all bugs are disabled", async () => {
    const { handle, call } = makeCheckoutHarness({
      silentPayload: false,
      staleRace: false,
      swallowed500: false,
      doubleSubmit: false
    })
    const report = await runConformanceHunt(call, CHECKOUT_TLA_SPEC, CHECKOUT_CONFORMANCE_PLAN)
    handle.dispose()

    expect(report.modelCheck.status).toBe("ok")
    expect(report.status).toBe("conforms")
    expect(report.matched).toBe(report.observationsCount)
    expect(report.shrunkSteps.length).toBe(0)
  })

  it("catches silentPayload via everystate.conform and shrinks to a 1-step repro", async () => {
    const { handle, call } = makeCheckoutHarness({
      silentPayload: true,
      staleRace: false,
      swallowed500: false,
      doubleSubmit: false
    })
    const report = await runConformanceHunt(call, CHECKOUT_TLA_SPEC, CHECKOUT_CONFORMANCE_PLAN)
    handle.dispose()

    expect(report.status).toBe("mismatch")
    expect(report.nearest.some((n) => n.differs.some((d) => d.var === "payloadTotal"))).toBe(true)
    expect(report.shrunkSteps.length).toBe(1)
    expect(report.shrunkSteps[0]!.label).toBe("apply_coupon(SAVE50)")
  })

  it("catches doubleSubmit via everystate.conform and shrinks to 1 concurrent step", async () => {
    const { handle, call } = makeCheckoutHarness({
      silentPayload: false,
      staleRace: false,
      swallowed500: false,
      doubleSubmit: true
    })
    const report = await runConformanceHunt(call, CHECKOUT_TLA_SPEC, CHECKOUT_CONFORMANCE_PLAN)
    handle.dispose()

    expect(report.status).toBe("mismatch")
    expect(report.nearest.some((n) => n.differs.some((d) => d.var === "orders"))).toBe(true)
    expect(report.shrunkSteps.length).toBe(1)
    expect(report.shrunkSteps[0]!.label).toBe("concurrent(submit_checkout x2)")
  })

  it("catches swallowed500 via everystate.conform and shrinks to fault + select_filter", async () => {
    const { handle, call } = makeCheckoutHarness({
      silentPayload: false,
      staleRace: false,
      swallowed500: true,
      doubleSubmit: false
    })
    const report = await runConformanceHunt(call, CHECKOUT_TLA_SPEC, CHECKOUT_CONFORMANCE_PLAN)
    handle.dispose()

    expect(report.status).toBe("mismatch")
    expect(report.nearest.some((n) => n.differs.some((d) => d.var === "errorShown"))).toBe(true)
    expect(report.shrunkSteps.length).toBe(2)
  })

  it("replays formal counterexamples against live code via runSpecGuidedChaos", async () => {
    const buggy = makeCheckoutHarness({
      silentPayload: true,
      staleRace: false,
      swallowed500: false,
      doubleSubmit: true
    })
    const buggyReplay = await runSpecGuidedChaos(buggy.call, CHECKOUT_TLA_SPEC)
    buggy.handle.dispose()

    expect(buggyReplay.cases.length).toBe(2)
    expect(buggyReplay.cases.every((c) => c.reproducedBug)).toBe(true)

    const clean = makeCheckoutHarness({
      silentPayload: false,
      staleRace: false,
      swallowed500: false,
      doubleSubmit: false
    })
    const cleanReplay = await runSpecGuidedChaos(clean.call, CHECKOUT_TLA_SPEC)
    clean.handle.dispose()

    expect(cleanReplay.cases.length).toBe(2)
    expect(cleanReplay.cases.every((c) => !c.reproducedBug && c.liveConformStatus === "conforms")).toBe(true)
  })
})
