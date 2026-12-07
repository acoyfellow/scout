import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

export interface DiffHunkRange {
  readonly file: string
  readonly start: number
  readonly end: number
}

export interface MutantEntry {
  readonly id: string
  readonly line: number
  readonly operator: string
  readonly status: "killed" | "survived" | "timeout" | "error" | "invalid"
}

export interface MutantRunOutput {
  readonly schema_version?: number
  readonly total: number
  readonly killed: number
  readonly survived: number
  readonly timeout: number
  readonly error: number
  readonly score?: number
  readonly mutants: readonly MutantEntry[]
}

const DEFAULT_OPERATORS = [
  "cond-boundary-gt",
  "cond-boundary-lt",
  "return-true-to-false",
  "return-false-to-true",
  "logical-and-to-or",
  "logical-or-to-and",
  "equality-strict-to-loose-neg",
  "inequality-to-equality"
]

const OPERATOR_HINTS: Record<string, string> = {
  "cond-boundary-gt": "`>` → `>=`",
  "cond-boundary-lt": "`<` → `<=`",
  "return-true-to-false": "`return true` → `return false`",
  "return-false-to-true": "`return false` → `return true`",
  "logical-and-to-or": "`&&` → `||`",
  "logical-or-to-and": "`||` → `&&`",
  "equality-strict-to-loose-neg": "`===` → `!==`",
  "inequality-to-equality": "`!==` → `===`"
}

const isNonTestTsFile = (file: string): boolean => {
  if (!/\.(ts|tsx)$/.test(file)) return false
  if (/(^|\/)(test|tests|__tests__)\//.test(file)) return false
  if (/\.(test|spec|d)\.(ts|tsx)$/.test(file)) return false
  return true
}

export const parseGitDiffHunks = (diffText: string): DiffHunkRange[] => {
  const ranges: DiffHunkRange[] = []
  let currentFile = ""
  for (const line of diffText.split("\n")) {
    if (line.startsWith("+++ b/")) {
      currentFile = line.slice(6).trim()
      continue
    }
    if (!currentFile || !isNonTestTsFile(currentFile)) continue
    const m = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/)
    if (!m) continue
    const start = Number(m[1])
    const count = m[2] === undefined ? 1 : Number(m[2])
    if (count <= 0) continue
    ranges.push({ file: currentFile, start, end: start + count - 1 })
  }
  return ranges
}

export const findMutantBinary = (): string | null => {
  const candidates = [process.env.SCOUT_MUTANT_BIN, "mutant", `${process.env.HOME ?? ""}/.local/bin/mutant`]
  for (const bin of candidates) {
    if (!bin) continue
    try {
      execFileSync(bin, ["--version"], { stdio: "ignore", timeout: 3000 })
      return bin
    } catch {}
  }
  return null
}

export const parseMutantFindings = (
  output: MutantRunOutput,
  opts: { readonly repo: string; readonly file: string; readonly testCmd: string; readonly url: string }
): ScoutFinding[] => {
  const survived = (output.mutants ?? []).filter((m) => m.status === "survived")
  const byLine = new Map<number, MutantEntry[]>()
  for (const m of survived) {
    const list = byLine.get(m.line) ?? []
    list.push(m)
    byLine.set(m.line, list)
  }

  const findings: ScoutFinding[] = []
  for (const [line, list] of byLine.entries()) {
    const ops = list.map((m) => OPERATOR_HINTS[m.operator] ?? m.operator).join(", ")
    const opIds = list.map((m) => m.operator).join(",")
    const isBoundary = list.some((m) => m.operator.startsWith("cond-boundary"))
    const severity = isBoundary ? "high" : "medium"
    findings.push({
      id: makeFindingId("mutate:diff", `${opts.file}:${line}:${opIds}`),
      layer: "mutate:diff",
      kind: "bug",
      severity,
      confidence: 0.99,
      impactScore: Math.round(severityWeight(severity) + (isBoundary ? 22 : 12)),
      title: `Surviving mutant at ${opts.file}:${line} (${ops})`,
      attribution: `${opts.file}:${line} [${opIds}]`,
      detail: `Tests still pass when mutating ${opts.file}:${line} (${ops}). ${output.killed}/${output.total} killed (${Math.round((output.score ?? 0) * 100)}% mutation score).`,
      metric: {
        name: "mutation_score",
        value: Math.round((output.score ?? 0) * 100),
        unit: "%",
        threshold: 100
      },
      fixHint: `Add an assertion in your test suite that fails when ${opts.file}:${line} changes ${ops}.`,
      verifySpec: {
        url: opts.url,
        layer: "mutate:diff",
        checkId: `${opts.file}:${line}:${opIds}`,
        steps: [
          {
            repo: opts.repo,
            file: opts.file,
            line,
            operators: opIds,
            testCmd: opts.testCmd
          }
        ]
      }
    })
  }
  return findings
}

const runMutantForRange = (
  bin: string,
  opts: {
    readonly repo: string
    readonly file: string
    readonly start?: number
    readonly end?: number
    readonly testCmd: string
    readonly operators: string
    readonly skipBaseline?: boolean
    readonly timeoutMs?: number
  }
): MutantRunOutput | null => {
  const fullPath = path.join(opts.repo, opts.file)
  if (!existsSync(fullPath)) return null

  const cacheDir = path.join(opts.repo, ".scout", "cache", "mutants")
  const cacheKey = createHash("sha256")
    .update(readFileSync(fullPath))
    .update(`|${opts.file}|${opts.start ?? 0}-${opts.end ?? 0}|${opts.operators}|${opts.testCmd}`)
    .digest("hex")
    .slice(0, 20)
  const cachePath = path.join(cacheDir, `${cacheKey}.json`)

  if (!opts.skipBaseline && existsSync(cachePath)) {
    try {
      return JSON.parse(readFileSync(cachePath, "utf8")) as MutantRunOutput
    } catch {}
  }

  const args = [
    "run",
    "--repo",
    opts.repo,
    "--file",
    opts.file,
    "--operators",
    opts.operators,
    "--test",
    opts.testCmd,
    "--timeout-ms",
    String(opts.timeoutMs ?? 20000),
    "--json"
  ]
  if (opts.start && opts.end) args.push("--line-range", `${opts.start}-${opts.end}`)
  if (opts.skipBaseline) args.push("--skip-baseline")

  let raw = ""
  try {
    raw = execFileSync(bin, args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 90000,
      maxBuffer: 10 * 1024 * 1024
    })
  } catch (err: any) {
    raw = String(err?.stdout ?? "")
  }
  const trimmed = raw.trim()
  if (!trimmed.startsWith("{")) return null
  try {
    const parsed = JSON.parse(trimmed) as MutantRunOutput
    try {
      mkdirSync(cacheDir, { recursive: true })
      writeFileSync(cachePath, JSON.stringify(parsed))
    } catch {}
    return parsed
  } catch {
    return null
  }
}

export const verifySingleMutant = (step: {
  readonly repo: string
  readonly file: string
  readonly line: number
  readonly operators: string
  readonly testCmd: string
}): { readonly killed: boolean; readonly detail: string } => {
  const bin = findMutantBinary()
  if (!bin) return { killed: false, detail: "mutant binary not found" }
  const out = runMutantForRange(bin, {
    repo: step.repo,
    file: step.file,
    start: step.line,
    end: step.line,
    operators: step.operators,
    testCmd: step.testCmd,
    skipBaseline: true
  })
  if (!out) return { killed: false, detail: "mutant run produced no JSON output" }
  const stillSurvived = (out.mutants ?? []).filter((m) => m.status === "survived")
  if (stillSurvived.length === 0) {
    return {
      killed: true,
      detail: `Mutant at ${step.file}:${step.line} [${step.operators}] killed (${out.killed}/${out.total}).`
    }
  }
  return {
    killed: false,
    detail: `Mutant at ${step.file}:${step.line} [${step.operators}] still survives.`
  }
}

const collectTargetRanges = (repo: string, baseRef: string, explicitFile?: string | null): DiffHunkRange[] => {
  if (explicitFile) {
    const full = path.join(repo, explicitFile)
    if (!existsSync(full)) return []
    const lineCount = readFileSync(full, "utf8").split("\n").length
    return [{ file: explicitFile, start: 1, end: lineCount }]
  }
  const cmds: readonly (readonly string[])[] = [
    ["diff", "-U0", `${baseRef}...HEAD`],
    ["diff", "-U0", "HEAD"],
    ["diff", "-U0"]
  ]
  for (const args of cmds) {
    try {
      const diff = execFileSync("git", args, { cwd: repo, encoding: "utf8", timeout: 10000 })
      const parsed = parseGitDiffHunks(diff)
      if (parsed.length > 0) return parsed
    } catch {}
  }
  return []
}

export const mutateDiffLayer: ScoutLayer = {
  id: "mutate:diff",
  kind: "bug",
  needs: [],
  run: async (ctx) => {
    const repo = ctx.mutateRepo
    const testCmd = ctx.mutateTestCmd
    if (!repo || !testCmd || !existsSync(repo)) return []
    const bin = findMutantBinary()
    if (!bin) return []

    const ranges = collectTargetRanges(repo, ctx.mutateBase ?? "HEAD~1", ctx.mutateFile ?? null)
    if (ranges.length === 0) return []

    const operators = DEFAULT_OPERATORS.join(",")
    const findings: ScoutFinding[] = []
    let evaluatedTotal = 0
    const MAX_MUTANTS = 25

    for (const r of ranges) {
      if (evaluatedTotal >= MAX_MUTANTS) break
      const out = runMutantForRange(bin, {
        repo,
        file: r.file,
        start: r.start,
        end: r.end,
        testCmd,
        operators
      })
      if (!out) continue
      evaluatedTotal += out.total
      findings.push(...parseMutantFindings(out, { repo, file: r.file, testCmd, url: ctx.url }))
    }
    return findings
  }
}
