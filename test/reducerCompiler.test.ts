import { describe, expect, it } from "vitest"
import { compileReducerToCircuit, falsifyReducer } from "../packages/scout/src/sim/reducerCompiler.ts"

const BUGGY_BILLING_REDUCER = `
function step(state, action) {
  let balance = state.balance
  let quota = state.quota
  let streak = state.streak
  let locked = state.locked

  if (action.withdraw > 0.5 && locked < 0.5) {
    balance = balance - 15
    quota = quota - 1
  }
  if (action.refund > 0.5) {
    balance = balance + 20
  }
  if (quota <= 2 && action.retry > 0.5) {
    streak = streak + 1
  }
  if (action.lock > 0.5) {
    locked = 1
  }
  if (streak >= 3 && action.applyPromo > 0.5 && locked < 0.5) {
    balance = balance - 200
  }

  return { balance, quota, streak, locked }
}
`

const FIXED_BILLING_REDUCER = `
function step(state, action) {
  let balance = state.balance
  let quota = state.quota
  let streak = state.streak
  let locked = state.locked

  if (action.withdraw > 0.5 && locked < 0.5) {
    balance = Math.max(0, balance - 15)
    quota = quota - 1
  }
  if (action.refund > 0.5) {
    balance = balance + 20
  }
  if (quota <= 2 && action.retry > 0.5) {
    streak = streak + 1
  }
  if (action.lock > 0.5) {
    locked = 1
  }
  if (streak >= 3 && action.applyPromo > 0.5 && locked < 0.5) {
    balance = Math.max(0, balance - 200)
  }

  return { balance, quota, streak, locked }
}
`

const ACME_CHECKOUT_REDUCER = `
function step(state, action) {
  let annual = state.annual
  let coupon = state.coupon
  let uiTotal = state.uiTotal
  let chargeTotal = state.chargeTotal

  if (action.toggleAnnual > 0.5) {
    annual = 1 - annual
  }
  if (action.applyCoupon > 0.5) {
    coupon = 1
  }

  let base = annual > 0.5 ? 490 : 49
  uiTotal = coupon > 0.5 ? base * 0.5 : base
  if (action.submit > 0.5) {
    chargeTotal = annual > 0.5 && coupon > 0.5 ? base : uiTotal
  } else {
    chargeTotal = uiTotal
  }

  return { annual, coupon, uiTotal, chargeTotal }
}
`

describe("TypeScript/JS AST -> Differentiable Circuit Compiler (reducerCompiler)", () => {
  it("compiles plain JS reducer with 100% parity against native JS execution", () => {
    const compiled = compileReducerToCircuit(BUGGY_BILLING_REDUCER)
    let sExact: Record<string, number> = { balance: 120, quota: 5, streak: 0, locked: 0 }
    let sNative: Record<string, number> = { ...sExact }
    const actions = [
      { withdraw: 1, refund: 0, retry: 0, lock: 0, applyPromo: 0 },
      { withdraw: 1, refund: 0, retry: 1, lock: 0, applyPromo: 0 },
      { withdraw: 1, refund: 0, retry: 1, lock: 0, applyPromo: 0 },
      { withdraw: 0, refund: 1, retry: 1, lock: 0, applyPromo: 0 },
      { withdraw: 0, refund: 0, retry: 1, lock: 0, applyPromo: 1 }
    ]
    for (const act of actions) {
      sExact = compiled.evalExact(sExact, act)
      sNative = compiled.evalNative(sNative, act)
      expect(sExact).toEqual(sNative)
    }
  })

  it("automatically compiles and falsifies a multi-step chained-guard billing bug via backprop (verified natively)", () => {
    const res = falsifyReducer({
      source: BUGGY_BILLING_REDUCER,
      initialState: { balance: 120, quota: 5, streak: 0, locked: 0 },
      actionFields: [
        { name: "withdraw", kind: "bool" },
        { name: "refund", kind: "bool" },
        { name: "retry", kind: "bool" },
        { name: "lock", kind: "bool" },
        { name: "applyPromo", kind: "bool" }
      ],
      invariantExpr: "state.balance >= 0",
      horizon: 7,
      steps: 140,
      restarts: 4
    })

    expect(res.found).toBe(true)
    expect(res.verifiedNative).toBe(true)
    expect(res.finalState!.balance).toBeLessThan(0)
  })

  it("reports zero false positives on the fixed billing reducer", () => {
    const res = falsifyReducer({
      source: FIXED_BILLING_REDUCER,
      initialState: { balance: 120, quota: 5, streak: 0, locked: 0 },
      actionFields: [
        { name: "withdraw", kind: "bool" },
        { name: "refund", kind: "bool" },
        { name: "retry", kind: "bool" },
        { name: "lock", kind: "bool" },
        { name: "applyPromo", kind: "bool" }
      ],
      invariantExpr: "state.balance >= 0",
      horizon: 7,
      steps: 60,
      restarts: 2
    })

    expect(res.found).toBe(false)
  })

  it("automatically falsifies the AcmeCloud annual+coupon silent payload mismatch straight from JS source", () => {
    const res = falsifyReducer({
      source: ACME_CHECKOUT_REDUCER,
      initialState: { annual: 0, coupon: 0, uiTotal: 49, chargeTotal: 49 },
      actionFields: [
        { name: "toggleAnnual", kind: "bool" },
        { name: "applyCoupon", kind: "bool" },
        { name: "submit", kind: "bool" }
      ],
      invariantExpr: "state.chargeTotal === state.uiTotal",
      horizon: 4,
      steps: 100,
      restarts: 3
    })

    expect(res.found).toBe(true)
    expect(res.verifiedNative).toBe(true)
    expect(res.finalState!.chargeTotal).toBe(490)
    expect(res.finalState!.uiTotal).toBe(245)
  })
})
