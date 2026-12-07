import { describe, expect, it } from "vitest"
import { parseGitDiffHunks, parseMutantFindings } from "../packages/scout/src/layers/mutateDiff.ts"

describe("mutate:diff layer", () => {
  it("extracts non-test TypeScript line ranges from unified diff", () => {
    const diff = [
      "diff --git a/src/pricing.ts b/src/pricing.ts",
      "+++ b/src/pricing.ts",
      "@@ -10,0 +11,4 @@",
      "@@ -28 +32 @@",
      "diff --git a/src/pricing.test.ts b/src/pricing.test.ts",
      "+++ b/src/pricing.test.ts",
      "@@ -1,0 +2,5 @@"
    ].join("\n")
    expect(parseGitDiffHunks(diff)).toEqual([
      { file: "src/pricing.ts", start: 11, end: 14 },
      { file: "src/pricing.ts", start: 32, end: 32 }
    ])
  })

  it("maps surviving mutants into ranked ScoutFindings with single-mutant verifySpec", () => {
    const findings = parseMutantFindings(
      {
        total: 4,
        killed: 3,
        survived: 1,
        timeout: 0,
        error: 0,
        score: 0.75,
        mutants: [
          { id: "m1", line: 10, operator: "logical-and-to-or", status: "killed" },
          { id: "m2", line: 28, operator: "cond-boundary-lt", status: "survived" }
        ]
      },
      { repo: "/tmp/app", file: "src/access.ts", testCmd: "node --test", url: "http://localhost:3000" }
    )
    expect(findings).toHaveLength(1)
    expect(findings[0]!.severity).toBe("high")
    expect(findings[0]!.title).toContain("src/access.ts:28")
    expect(findings[0]!.verifySpec?.steps?.[0]).toMatchObject({
      file: "src/access.ts",
      line: 28,
      operators: "cond-boundary-lt"
    })
  })
})
