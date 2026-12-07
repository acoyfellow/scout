import { describe, expect, it } from "vitest"
import { buildRaceFindings } from "../packages/scout/src/layers/chaosRace.ts"
import { BUILTIN_LAYERS, resolveLayers } from "../packages/scout/src/layers/runner.ts"

describe("chaos:race layer", () => {
  it("maps double_submit, out_of_order_race, and unhandled_5xx into high-severity findings", () => {
    const findings = buildRaceFindings("http://localhost:3000", [
      {
        kind: "double_submit",
        selector: "#pay",
        endpoint: "POST /api/orders",
        detail: "2 POSTs sent",
        fixHint: "Disable button"
      },
      {
        kind: "out_of_order_race",
        selector: "#a -> #b",
        endpoint: "/api/items",
        detail: "stale reply won",
        fixHint: "Use AbortController"
      },
      {
        kind: "unhandled_5xx",
        selector: "#pay",
        endpoint: "/api/orders",
        detail: "stuck spinner",
        fixHint: "Clear loading in finally"
      }
    ])
    expect(findings).toHaveLength(3)
    expect(findings.every((f) => f.severity === "high" && f.layer === "chaos:race")).toBe(true)
    expect(resolveLayers(BUILTIN_LAYERS, "chaos", null).map((l) => l.id)).toContain("chaos:race")
  })
})
