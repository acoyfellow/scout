import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

const findSemguardBinary = (): string | null => {
  const candidates = [process.env.SCOUT_SEMGUARD_BIN, "semguard", `${process.env.HOME ?? ""}/.local/bin/semguard`]
  for (const bin of candidates) {
    if (!bin) continue
    try {
      execFileSync(bin, ["--version"], { stdio: "ignore", timeout: 3000 })
      return bin
    } catch {}
  }
  return null
}

type SemguardViolation = {
  readonly rule: string
  readonly severity?: string
  readonly summary?: string
  readonly file?: string
  readonly line?: number
  readonly status?: string
  readonly span?: { readonly snippet?: string }
}

export const parseSemguardFindings = (rawJson: string, url: string, rootDir: string): ScoutFinding[] => {
  const parsed = JSON.parse(rawJson) as { passed?: boolean; violations?: readonly SemguardViolation[] }
  const violations = (parsed.violations ?? []).filter((v) => v.status !== "baselined")
  const findings: ScoutFinding[] = []
  const byRule = new Map<string, SemguardViolation[]>()
  for (const v of violations) {
    const list = byRule.get(v.rule) ?? []
    list.push(v)
    byRule.set(v.rule, list)
  }

  for (const [rule, list] of byRule.entries()) {
    const first = list[0]!
    const isErr = (first.severity ?? "").toLowerCase() === "error"
    const severity = isErr ? "high" : "medium"
    const locations = list
      .slice(0, 4)
      .map((v) => `${v.file ?? "?"}:${v.line ?? 0}`)
      .join(", ")
    const snippet = first.span?.snippet ? ` (${first.span.snippet.slice(0, 60)})` : ""
    findings.push({
      id: makeFindingId("static:semguard", `${rule}:${first.file ?? ""}:${first.line ?? 0}`),
      layer: "static:semguard",
      kind: "bug",
      severity,
      confidence: 0.98,
      impactScore: Math.round(severityWeight(severity) + Math.min(25, list.length * 4)),
      title: `Semguard ${first.severity ?? "warning"} [${rule}] (${list.length}x): ${(first.summary ?? rule).slice(0, 96)}`,
      attribution: `${locations}${snippet}`,
      detail: `${first.summary ?? rule} Root: ${path.basename(rootDir)}. Matches: ${locations}${list.length > 4 ? ` (+${list.length - 4} more)` : ""}.`,
      fixHint: first.summary ?? `Fix all ${list.length} violations of ${rule}.`,
      verifySpec: {
        url,
        layer: "static:semguard",
        checkId: `${rule}:${first.file ?? ""}:${first.line ?? 0}`
      }
    })
  }
  return findings
}

export const semguardLayer: ScoutLayer = {
  id: "static:semguard",
  kind: "bug",
  needs: [],
  run: async (ctx) => {
    if (!ctx.semguardRoot || !existsSync(ctx.semguardRoot)) return []
    const bin = findSemguardBinary()
    if (!bin) return []

    let raw = ""
    try {
      raw = execFileSync(bin, ["check", "--root", ctx.semguardRoot, "--no-server", "--format", "json"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 20000,
        maxBuffer: 10 * 1024 * 1024
      })
    } catch (err: any) {
      raw = String(err?.stdout ?? "")
    }
    const trimmed = raw.trim()
    if (!trimmed.startsWith("{")) return []
    try {
      return parseSemguardFindings(trimmed, ctx.url, ctx.semguardRoot)
    } catch {
      return []
    }
  }
}
