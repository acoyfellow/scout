import { describe, expect, it } from "vitest"
import {
  hashState,
  isPreviewEnvironment,
  mountScoutDiagnostics,
  redactSecrets
} from "../packages/scout/src/index"
import {
  diffValues,
  runCoverageHunt,
  runDifferentialOracle,
  type HuntStep
} from "../packages/scout/src/hunter"

describe("@acoyfellow/scout core & autonomous hunter", () => {
  it("refuses plain production hosts and mounts on preview hosts", () => {
    expect(isPreviewEnvironment("app.example.com")).toBe(false)
    expect(isPreviewEnvironment("pr-42.example.pages.dev")).toBe(true)
    expect(isPreviewEnvironment("preview.example.com")).toBe(true)
    expect(isPreviewEnvironment("localhost")).toBe(true)
    expect(isPreviewEnvironment("app.example.com", "?scout=1")).toBe(true)
  })

  it("recursively redacts secret-shaped keys and computes stable FNV-1a state hashes", () => {
    const cleaned = redactSecrets({
      route: "/checkout",
      authCookie: "secret-cookie",
      nested: { apiKey: "sk-123", sessionToken: "tok", totalCents: 2450 }
    })
    expect(cleaned).toEqual({
      route: "/checkout",
      authCookie: "[REDACTED]",
      nested: { apiKey: "[REDACTED]", sessionToken: "[REDACTED]", totalCents: 2450 }
    })
    expect(hashState({ b: 2, a: 1 })).toBe(hashState({ a: 1, b: 2 }))
    expect(hashState({ a: 1 })).not.toBe(hashState({ a: 2 }))
  })

  it("explores state graph, detects failing invariants, and delta-debug shrinks traces to minimal repros", async () => {
    let coupon: string | null = null
    let uiTotal = 4900
    let payloadCharge = 4900
    let cycle = "monthly"
    let orders = 0

    const handle = mountScoutDiagnostics({
      appName: "test-preview",
      previewRef: "pr-7.test.pages.dev",
      enabled: true,
      getState: () => ({ cycle, coupon, uiTotal, payloadCharge, orders }),
      reset: () => {
        coupon = null
        uiTotal = 4900
        payloadCharge = 4900
        cycle = "monthly"
        orders = 0
      },
      invariants: [
        {
          id: "billing_match",
          title: "UI total matches charge payload",
          severity: "critical",
          check: () => ({
            ok: uiTotal === payloadCharge,
            expected: `${uiTotal}`,
            actual: `${payloadCharge}`,
            detail: "Payload drifted from UI total"
          })
        },
        {
          id: "idempotent_submit",
          title: "Single order per cart",
          severity: "critical",
          check: () => ({
            ok: orders <= 1,
            expected: "orders <= 1",
            actual: `orders=${orders}`,
            detail: "Concurrent submit charged twice"
          })
        }
      ],
      actions: [
        {
          name: "set_cycle",
          description: "Switch billing cycle",
          run: (p) => {
            cycle = String(p.cycle ?? "monthly")
            return { cycle }
          }
        },
        {
          name: "apply_coupon",
          description: "Apply SAVE50",
          run: () => {
            coupon = "SAVE50"
            uiTotal = 2450
            return { uiTotal, payloadCharge }
          }
        },
        {
          name: "submit",
          description: "Submit order",
          run: () => {
            orders += 1
            return { orders }
          }
        }
      ]
    })

    const steps: HuntStep[] = [
      { kind: "action", name: "set_cycle", params: { cycle: "annual" }, label: "set_cycle(annual)" },
      { kind: "action", name: "set_cycle", params: { cycle: "monthly" }, label: "set_cycle(monthly)" },
      { kind: "action", name: "set_cycle", params: { cycle: "annual" }, label: "set_cycle(annual)" },
      { kind: "action", name: "apply_coupon", params: { code: "SAVE50" }, label: "apply_coupon(SAVE50)" },
      {
        kind: "concurrent",
        calls: [
          { name: "submit", params: {} },
          { name: "submit", params: {} }
        ],
        label: "race(submit || submit)"
      }
    ]

    const report = await runCoverageHunt(handle.callTool, { steps })
    expect(report.uniqueStates).toBeGreaterThanOrEqual(4)
    expect(report.findings.length).toBe(2)

    const billing = report.findings.find((f) => f.invariantId === "billing_match")!
    expect(billing.rawStepCount).toBe(4)
    expect(billing.shrunkStepCount).toBe(1)
    expect(billing.minimalSteps[0]?.label).toBe("apply_coupon(SAVE50)")

    const doubleSubmit = report.findings.find((f) => f.invariantId === "idempotent_submit")!
    expect(doubleSubmit.rawStepCount).toBe(5)
    expect(doubleSubmit.shrunkStepCount).toBe(1)
    expect(doubleSubmit.minimalSteps[0]?.label).toBe("race(submit || submit)")

    handle.dispose()
  })

  it("diffs main vs pr-42 in lockstep with zero custom invariants and shrinks the first divergence", async () => {
    const makeApp = (buggy: boolean) => {
      let cycle = "monthly"
      let uiTotal = 4900
      let payloadCharge = 4900
      return mountScoutDiagnostics({
        appName: buggy ? "pr" : "main",
        previewRef: buggy ? "pr.pages.dev" : "main.pages.dev",
        enabled: true,
        getState: () => ({ cycle, uiTotal, payloadCharge }),
        reset: () => {
          cycle = "monthly"
          uiTotal = 4900
          payloadCharge = 4900
        },
        actions: [
          {
            name: "set_cycle",
            description: "Set cycle",
            run: (p) => {
              cycle = String(p.cycle ?? "monthly")
              uiTotal = cycle === "annual" ? 49000 : 4900
              payloadCharge = uiTotal
            }
          },
          {
            name: "apply_coupon",
            description: "Apply coupon",
            run: () => {
              uiTotal = Math.round(uiTotal / 2)
              if (!buggy) payloadCharge = uiTotal
            }
          }
        ]
      })
    }

    const base = makeApp(false)
    const cand = makeApp(true)
    const plan: HuntStep[] = [
      { kind: "action", name: "set_cycle", params: { cycle: "annual" }, label: "set_cycle(annual)" },
      { kind: "action", name: "set_cycle", params: { cycle: "monthly" }, label: "set_cycle(monthly)" },
      { kind: "action", name: "apply_coupon", params: { code: "SAVE50" }, label: "apply_coupon(SAVE50)" }
    ]

    const diff = await runDifferentialOracle(base.callTool, cand.callTool, plan)
    expect(diff.firstDivergenceStep).toBe(3)
    expect(diff.rawStepsToDivergence).toBe(3)
    expect(diff.shrunkDivergenceSteps.length).toBe(1)
    expect(diff.shrunkDivergenceSteps[0]?.label).toBe("apply_coupon(SAVE50)")
    expect(diffValues({ a: 1, b: 2 }, { a: 1, b: 3 })).toEqual([
      { path: "b", baseline: 2, candidate: 3 }
    ])

    base.dispose()
    cand.dispose()
  })
})
