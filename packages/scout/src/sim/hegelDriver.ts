import * as hegel from "@hegeldev/hegel"
import * as gs from "@hegeldev/hegel/generators"
import { SimWorld, type WitnessStep } from "./kernel.ts"
import type { Machine } from "./machine.ts"

export interface HegelSimOptions {
  readonly testCases?: number
  readonly stepCount?: number
  readonly maxTabs?: number
  readonly seed?: bigint | number
}

export interface HegelSimResult {
  readonly ok: boolean
  readonly runs: number
  readonly durationMs: number
  readonly failure: string | null
  readonly minimalWitness: readonly WitnessStep[]
  readonly hegelReport: string | null
}

export const simulateWithHegel = <S, E>(
  machine: Machine<S, E>,
  opts: HegelSimOptions = {}
): HegelSimResult => {
  const t0 = Date.now()
  let runs = 0
  let lastFailure: string | null = null
  let lastWitness: WitnessStep[] = []

  const sm: hegel.stateful.StateMachine<SimWorld<S, E>> = {
    rules: {
      userAction: {
        weight: 4,
        apply: (tc: hegel.TestCase, world: SimWorld<S, E>) => {
          const tabIdx = tc.draw(gs.integers({ minValue: 0, maxValue: world.tabs.length - 1 }))
          const actions = machine.actionsFor(world.tabs[tabIdx]!)
          tc.assume(actions.length > 0)
          const idx = tc.draw(gs.integers({ minValue: 0, maxValue: actions.length - 1 }))
          world.stepUserAction(tabIdx, actions[idx]!)
        }
      },
      deliverHttp: {
        weight: 3,
        apply: (tc: hegel.TestCase, world: SimWorld<S, E>) => {
          tc.assume(world.pendingHttp.length > 0)
          const idx = tc.draw(gs.integers({ minValue: 0, maxValue: world.pendingHttp.length - 1 }))
          const fail500 = tc.draw(gs.booleans())
          world.deliverHttp(idx, fail500 ? "500" : "ok")
        }
      },
      advanceClock: {
        weight: 2,
        apply: (tc: hegel.TestCase, world: SimWorld<S, E>) => {
          tc.assume(world.pendingTimers.length > 0)
          const minutes = tc.draw(gs.integers({ minValue: 1, maxValue: 120 }))
          world.advanceClock(minutes * 60 * 1000)
        }
      },
      reloadTab: {
        weight: 2,
        apply: (tc: hegel.TestCase, world: SimWorld<S, E>) => {
          const tabIdx = tc.draw(gs.integers({ minValue: 0, maxValue: world.tabs.length - 1 }))
          world.reloadTab(tabIdx)
        }
      },
      upgradeIdb: {
        weight: 1,
        apply: (tc: hegel.TestCase, world: SimWorld<S, E>) => {
          const dbs = [...world.openIdbs.keys()]
          tc.assume(dbs.length > 0 && world.tabs.length > 1)
          const tabIdx = tc.draw(gs.integers({ minValue: 0, maxValue: world.tabs.length - 1 }))
          world.upgradeIdb(tabIdx, dbs[0]!)
        }
      }
    },
    invariants: {
      machineInvariants: {
        alwaysCheck: true,
        check: (_tc: hegel.TestCase, world: SimWorld<S, E>) => {
          const violation = world.checkInvariants()
          if (violation) {
            lastFailure = violation
            lastWitness = world.witness.slice()
            throw new Error(violation)
          }
        }
      }
    }
  }

  try {
    hegel.test(
      (tc: hegel.TestCase) => {
        runs++
        const tabCount = tc.draw(gs.integers({ minValue: 1, maxValue: opts.maxTabs ?? 2 }))
        const world = new SimWorld(machine, tabCount)
        hegel.stateful.run(tc, sm, world, { stepCount: opts.stepCount ?? 18 })
      },
      {
        testCases: opts.testCases ?? 120,
        database: hegel.Database.disabled,
        seed: opts.seed !== undefined ? BigInt(opts.seed) : 42n,
        suppressHealthCheck: [hegel.HealthCheck.FilterTooMuch, hegel.HealthCheck.TooSlow]
      }
    )
    return {
      ok: true,
      runs,
      durationMs: Date.now() - t0,
      failure: null,
      minimalWitness: [],
      hegelReport: null
    }
  } catch (err) {
    return {
      ok: false,
      runs,
      durationMs: Date.now() - t0,
      failure: lastFailure ?? (err instanceof Error ? err.message : String(err)),
      minimalWitness: lastWitness,
      hegelReport: err instanceof Error ? err.message : String(err)
    }
  }
}
