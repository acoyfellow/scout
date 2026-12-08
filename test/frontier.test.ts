import { describe, expect, it } from "vitest"
import { buildFailureCapsule, compareReplayRuns } from "../packages/scout/src/capsule.ts"
import { buildClockFindings } from "../packages/scout/src/layers/dstClock.ts"
import { buildSymmetryFindings } from "../packages/scout/src/layers/metaSymmetry.ts"
import { BUILTIN_LAYERS, resolveLayers } from "../packages/scout/src/layers/runner.ts"
import { createSeededRng, createTraceBus } from "../packages/scout/src/layers/seams.ts"
import { buildRoundtripFindings } from "../packages/scout/src/layers/stateRoundtrip.ts"
import { buildSyncTabsFindings } from "../packages/scout/src/layers/syncTabs.ts"

describe("frontier seams + 4 bleeding-edge layers + failure capsule", () => {
  it("produces identical seeded PRNG sequences per label and records trace events", () => {
    const r1 = createSeededRng("seed-42", "dst:clock")
    const r2 = createSeededRng("seed-42", "dst:clock")
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()])
    const bus = createTraceBus()
    bus.emit("clock:advance", { deltaMs: 3300000 })
    expect(bus.read("clock:advance")).toHaveLength(1)
  })

  it("registers all 4 frontier layers under --pack frontier (23 built-in layers total)", () => {
    expect(BUILTIN_LAYERS).toHaveLength(23)
    expect(resolveLayers(BUILTIN_LAYERS, "frontier", null).map((l) => l.id)).toEqual([
      "state:roundtrip",
      "dst:clock",
      "sync:tabs",
      "meta:symmetry"
    ])
  })

  it("maps roundtrip, symmetry, clock, and multi-tab issues and detects replay divergence", () => {
    const f1 = buildRoundtripFindings("http://localhost", [
      { kind: "reload_state_lost", control: "Tab Pro", detail: "reverted", fixHint: "persist in URL" }
    ])
    const f2 = buildSymmetryFindings("http://localhost", [
      { kind: "body_scroll_locked", pair: "Modal", detail: "overflow:hidden", fixHint: "cleanup" }
    ])
    const f3 = buildClockFindings("http://localhost", "s1", [{ step: "pageerror", deltaLabel: "55m", detail: "boom" }])
    const f4 = buildSyncTabsFindings("http://localhost", [
      { kind: "idb_version_blocked", detail: "blocked", fixHint: "add onversionchange" }
    ])
    expect([...f1, ...f2, ...f3, ...f4]).toHaveLength(4)

    const cap = buildFailureCapsule({
      url: "http://localhost",
      seed: "s1",
      layers: ["dst:clock"],
      storage: { url: "http://localhost", localStorage: {}, sessionStorage: {} },
      trace: [{ seq: 1, tsMs: 1, type: "clock:advance", payload: { deltaMs: 1000 } }],
      findings: f3
    })
    const same = compareReplayRuns(
      cap.id,
      { trace: cap.trace, findings: f3 },
      { trace: cap.trace, findings: f3 }
    )
    expect(same.deterministic).toBe(true)

    const div = compareReplayRuns(
      cap.id,
      { trace: [{ seq: 1, tsMs: 1, type: "clock:advance", payload: { fired: 1 } }], findings: f3 },
      { trace: [{ seq: 1, tsMs: 1, type: "clock:advance", payload: { fired: 2 } }], findings: f3 }
    )
    expect(div.deterministic).toBe(false)
    expect(div.firstDivergenceIndex).toBe(1)
  })
})
