import { describe, expect, it } from "vitest"
import { parseSemguardFindings } from "../packages/scout/src/layers/semguardLayer.ts"

describe("static:semguard layer", () => {
  it("maps new semguard violations into ranked ScoutFindings and ignores baselined ones", () => {
    const raw = JSON.stringify({
      passed: false,
      violations: [
        {
          rule: "typescript/no-empty-catch",
          severity: "error",
          summary: "No empty catch blocks.",
          file: "src/app.ts",
          line: 14,
          status: "new",
          span: { snippet: "catch (e) {}" }
        },
        {
          rule: "typescript/old-rule",
          severity: "warning",
          summary: "Ignored baselined violation.",
          file: "src/old.ts",
          line: 3,
          status: "baselined"
        }
      ]
    })
    const findings = parseSemguardFindings(raw, "http://localhost:3000", "/tmp/demo")
    expect(findings).toHaveLength(1)
    expect(findings[0]!.layer).toBe("static:semguard")
    expect(findings[0]!.severity).toBe("high")
    expect(findings[0]!.attribution).toContain("src/app.ts:14")
  })
})
