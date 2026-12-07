import { describe, expect, it } from "vitest"
import { computeDifferentialLiveReport } from "../packages/scout/src/diffLive.ts"
import type { ScoutFinding } from "../packages/scout/src/layers/types.ts"

const mk = (id: string, layer: string, checkId: string, title: string): ScoutFinding => ({
  id,
  layer,
  kind: "bug",
  severity: "high",
  confidence: 0.95,
  impactScore: 85,
  title,
  attribution: checkId,
  detail: title,
  verifySpec: { url: "https://example.com", layer, checkId }
})

describe("scout diff-live", () => {
  it("masks pre-existing and flaky prod findings and isolates true PR regressions", () => {
    const pre = mk("f1", "a11y:wcag", "landmark-main:body", "Missing <main>")
    const flaky = mk("f2", "net:hygiene", "slow:/api/ping", "Flaky slow ping")
    const reg = mk("f3", "a11y:wcag", "image-alt:img#hero", "Image missing alt")
    const report = computeDifferentialLiveReport(
      { url: "https://prod.example.com", findings: [pre, flaky], networkLog: [] },
      { url: "https://prod.example.com", findings: [pre], networkLog: [] },
      { url: "https://pr-42.example.com", findings: [pre, reg], networkLog: [] },
      900
    )
    expect(report.preExistingCount).toBe(1)
    expect(report.flakyMaskedCount).toBe(1)
    expect(report.regressions.map((f) => f.id)).toEqual(["f3"])
    expect(report.resolved).toHaveLength(0)
  })
})
