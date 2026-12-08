import { describe, expect, it } from "vitest"
import {
  DEFAULT_COUPLED_SPEC,
  runExactRollout,
  searchDifferentiableBackprop,
  searchExplicitBfs,
  searchRandomFuzzer
} from "../packages/scout/src/sim/diffCheck.ts"

describe("Handwired-style Differentiable Model Checker (100-register state machine, 2^120 action sequences)", () => {
  it("finds a verified exact counterexample where explicit BFS and random fuzzing both fail", () => {
    const bfs = searchExplicitBfs(DEFAULT_COUPLED_SPEC, 6000)
    const rand = searchRandomFuzzer(DEFAULT_COUPLED_SPEC, 4000, 1337)
    const diff = searchDifferentiableBackprop(DEFAULT_COUPLED_SPEC, { steps: 160, lr: 0.35, seed: 42 })

    expect(bfs.found).toBe(false)
    expect(rand.found).toBe(false)
    expect(diff.found).toBe(true)
    expect(diff.witness).toBeDefined()
    expect(diff.finalBalance).toBeLessThan(0)

    const replayed = runExactRollout(diff.witness!, DEFAULT_COUPLED_SPEC)
    expect(replayed.ok).toBe(false)
    expect(replayed.finalBalance).toBeLessThan(0)
  })

  it("reports zero false positives on the fixed invariant-clean circuit", () => {
    const cleanSpec = { ...DEFAULT_COUPLED_SPEC, plantedBug: false }
    const diff = searchDifferentiableBackprop(cleanSpec, { steps: 80, lr: 0.35, seed: 42 })
    expect(diff.found).toBe(false)
    expect(diff.finalBalance).toBeGreaterThanOrEqual(0)
  })
})
