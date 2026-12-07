import { describe, expect, it } from "vitest"
import { createAcmeMachine } from "../packages/scout/src/sim/acmeMachine.ts"
import { simulateWithHegel } from "../packages/scout/src/sim/hegelDriver.ts"

describe("Hegel-driven Effectful State Machine Simulator", () => {
  it("passes 150 multi-tab + virtual-clock + out-of-order HTTP swarm schedules on clean machine", () => {
    const res = simulateWithHegel(createAcmeMachine({}), { testCases: 150, stepCount: 18, maxTabs: 2, seed: 42n })
    expect(res.ok).toBe(true)
    expect(res.runs).toBe(150)
  })

  it("finds and shrinks concurrent double-submit", () => {
    const res = simulateWithHegel(createAcmeMachine({ doubleSubmit: true }), { testCases: 120, stepCount: 12, maxTabs: 1, seed: 42n })
    expect(res.ok).toBe(false)
    expect(res.failure).toContain("no_double_charge")
    expect(res.minimalWitness.length).toBeLessThanOrEqual(3)
  })

  it("finds and shrinks swallowed HTTP 500", () => {
    const res = simulateWithHegel(createAcmeMachine({ swallowed500: true }), { testCases: 120, stepCount: 12, maxTabs: 1, seed: 42n })
    expect(res.ok).toBe(false)
    expect(res.failure).toContain("no_swallowed_500")
    expect(res.minimalWitness.length).toBeLessThanOrEqual(3)
  })

  it("finds and shrinks stale out-of-order HTTP race in milliseconds", () => {
    const res = simulateWithHegel(createAcmeMachine({ staleRace: true }), { testCases: 200, stepCount: 16, maxTabs: 1, seed: 42n })
    expect(res.ok).toBe(false)
    expect(res.failure).toContain("no_stale_catalog_race")
    expect(res.minimalWitness.length).toBeLessThanOrEqual(5)
  })

  it("finds and shrinks +55m virtual-clock token-refresh crash", () => {
    const res = simulateWithHegel(createAcmeMachine({ timerCrash55m: true }), { testCases: 120, stepCount: 12, maxTabs: 1, seed: 42n })
    expect(res.ok).toBe(false)
    expect(res.failure).toContain("refreshToken")
    expect(res.minimalWitness.length).toBeLessThanOrEqual(2)
  })

  it("finds and shrinks F5 reload state loss", () => {
    const res = simulateWithHegel(createAcmeMachine({ reloadStateLost: true }), { testCases: 120, stepCount: 12, maxTabs: 1, seed: 42n })
    expect(res.ok).toBe(false)
    expect(res.failure).toContain("reload_preserves_plan")
    expect(res.minimalWitness.length).toBeLessThanOrEqual(3)
  })

  it("finds and shrinks multi-tab logout desync", () => {
    const res = simulateWithHegel(createAcmeMachine({ logoutDesync: true }), { testCases: 120, stepCount: 12, maxTabs: 2, seed: 42n })
    expect(res.ok).toBe(false)
    expect(res.failure).toContain("cross_tab_auth_sync")
    expect(res.minimalWitness.length).toBeLessThanOrEqual(2)
  })

  it("finds and shrinks multi-tab IndexedDB onblocked deadlock", () => {
    const res = simulateWithHegel(createAcmeMachine({ idbBlocked: true }), { testCases: 120, stepCount: 12, maxTabs: 2, seed: 42n })
    expect(res.ok).toBe(false)
    expect(res.failure).toContain("idb_version_blocked")
    expect(res.minimalWitness.length).toBeLessThanOrEqual(2)
  })
})
