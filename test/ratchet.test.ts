import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { admitRatchetGuard } from "../packages/scout/src/ratchet.ts"
import type { ScoutFinding } from "../packages/scout/src/layers/types.ts"

const sampleFinding: ScoutFinding = {
  id: "f_xss01",
  layer: "sec:taint",
  kind: "bug",
  severity: "critical",
  confidence: 0.99,
  impactScore: 125,
  title: "DOM-XSS taint flow: user input reached innerHTML on div#preview",
  attribution: "innerHTML on div#preview",
  detail: "Canary flowed into innerHTML",
  fixHint: "Use textContent"
}

describe("scout ratchet self-ratcheting admission gate", () => {
  it("admits a guard only when it fires on pre-fix and is silent on post-fix", () => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), "scout-ratchet-"))
    try {
      const beforeFile = path.join(tmp, "before.ts")
      const afterFile = path.join(tmp, "after.ts")
      writeFileSync(beforeFile, `el.innerHTML = userInput\n`)
      writeFileSync(afterFile, `el.textContent = userInput\n`)

      const ok = admitRatchetGuard({ cwd: tmp, finding: sampleFinding, beforePath: beforeFile, afterPath: afterFile })
      expect(ok.admitted).toBe(true)
      expect(ok.beforeHits).toBe(1)
      expect(ok.afterHits).toBe(0)

      const vacuous = admitRatchetGuard({ cwd: tmp, finding: sampleFinding, beforePath: afterFile, afterPath: afterFile })
      expect(vacuous.admitted).toBe(false)

      const stillBad = admitRatchetGuard({ cwd: tmp, finding: sampleFinding, beforePath: beforeFile, afterPath: beforeFile })
      expect(stillBad.admitted).toBe(false)
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})
