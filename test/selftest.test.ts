import { describe, expect, it } from "vitest"
import { BUILTIN_SELFTEST_PROBES, formatSelftestReport } from "../packages/scout/src/selftest.ts"

describe("scout selftest", () => {
  it("ships seeded fault probes for core runtime layers and formats sensitivity matrix", () => {
    expect(BUILTIN_SELFTEST_PROBES.map((p) => p.layerId)).toEqual([
      "a11y:wcag",
      "ui:matrix",
      "sec:hygiene",
      "mem:leaks"
    ])
    const txt = formatSelftestReport({
      url: "http://127.0.0.1:5247/",
      durationMs: 1200,
      sensitiveCount: 4,
      totalProbes: 4,
      results: [
        {
          layerId: "a11y:wcag",
          faultName: "unnamed-button",
          status: "SENSITIVE",
          durationMs: 25,
          caughtTitle: "[WCAG 4.1.2] Interactive button has no accessible name"
        }
      ]
    })
    expect(txt).toContain("4/4 layers SENSITIVE")
    expect(txt).toContain("[SENSITIVE]")
  })
})
