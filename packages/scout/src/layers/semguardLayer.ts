import { execFileSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

const STATIC_PERF_SKIP_DIRS = new Set(["node_modules", "dist", ".git", ".scout", "coverage", ".wrangler", "build"])
const STATIC_PERF_EXT_RE = /\.(css|ts|tsx|js|jsx|svelte|vue|html)$/i
const UNSCOPED_HAS_RE = /(?:^|[\s,}])(?:html|body|:root|\*):has\s*\(/i
const RAW_RESIZE_OBSERVER_RE = /new\s+ResizeObserver\s*\(\s*(?:async\s*)?(?:\([^)]*\)|[a-zA-Z_$][\w$]*)\s*=>\s*\{([\s\S]{0,400})\}/g
const SYNC_LAYOUT_READ_RE = /\b(offsetHeight|offsetWidth|clientHeight|clientWidth|scrollHeight|getBoundingClientRect)\b/

const walkSourceFiles = (dir: string, out: string[] = [], limit = 250): string[] => {
  if (out.length >= limit || !existsSync(dir)) return out
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const ent of entries) {
    if (out.length >= limit) break
    if (ent.isDirectory()) {
      if (STATIC_PERF_SKIP_DIRS.has(ent.name)) continue
      walkSourceFiles(path.join(dir, ent.name), out, limit)
    } else if (ent.isFile() && STATIC_PERF_EXT_RE.test(ent.name)) {
      out.push(path.join(dir, ent.name))
    }
  }
  return out
}

export const scanStaticPerfUiRules = (rootDir: string, url: string): ScoutFinding[] => {
  const files = walkSourceFiles(rootDir)
  const hasHits: string[] = []
  const roHits: string[] = []

  for (const file of files) {
    let text = ""
    try {
      text = readFileSync(file, "utf8")
    } catch {
      continue
    }
    const rel = path.relative(rootDir, file)
    if (file.endsWith(".css") || file.endsWith(".html") || file.endsWith(".svelte")) {
      const lines = text.split("\n")
      for (let i = 0; i < lines.length; i++) {
        if (UNSCOPED_HAS_RE.test(lines[i]!)) {
          hasHits.push(`${rel}:${i + 1}`)
        }
      }
    }
    if (!file.endsWith(".css")) {
      RAW_RESIZE_OBSERVER_RE.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = RAW_RESIZE_OBSERVER_RE.exec(text)) !== null) {
        const body = match[1] ?? ""
        if (SYNC_LAYOUT_READ_RE.test(body) && !/requestAnimationFrame|debounce|throttle/i.test(body)) {
          const line = text.slice(0, match.index).split("\n").length
          roHits.push(`${rel}:${line}`)
        }
      }
    }
  }

  const findings: ScoutFinding[] = []
  if (hasHits.length > 0) {
    findings.push({
      id: makeFindingId("static:semguard", `perf-ui:no-unscoped-has:${hasHits[0]}`),
      layer: "static:semguard",
      kind: "perf",
      severity: "medium",
      confidence: 0.92,
      impactScore: Math.round(severityWeight("medium") + Math.min(20, hasHits.length * 4)),
      title: `Static perf-ui [no-unscoped-has] (${hasHits.length}x): global :has() selector forces full-document style invalidation`,
      attribution: hasHits.slice(0, 4).join(", "),
      detail: `Root/global :has() selectors (${hasHits.slice(0, 4).join(", ")}) trigger document-wide selector re-evaluation on every DOM mutation.`,
      fixHint: "Scope :has() to a local component container class instead of html, body, :root, or *.",
      verifySpec: { url, layer: "static:semguard", checkId: `perf-ui:no-unscoped-has:${hasHits[0]}` }
    })
  }
  if (roHits.length > 0) {
    findings.push({
      id: makeFindingId("static:semguard", `perf-ui:no-raw-resize-observer:${roHits[0]}`),
      layer: "static:semguard",
      kind: "perf",
      severity: "medium",
      confidence: 0.9,
      impactScore: Math.round(severityWeight("medium") + Math.min(20, roHits.length * 5)),
      title: `Static perf-ui [no-raw-resize-observer] (${roHits.length}x): unthrottled ResizeObserver reading layout synchronously`,
      attribution: roHits.slice(0, 4).join(", "),
      detail: `ResizeObserver callbacks (${roHits.slice(0, 4).join(", ")}) read synchronous layout metrics without requestAnimationFrame throttling, risking reflow cascades.`,
      fixHint: "Use ResizeObserverEntry.contentRect or schedule layout reads inside requestAnimationFrame.",
      verifySpec: { url, layer: "static:semguard", checkId: `perf-ui:no-raw-resize-observer:${roHits[0]}` }
    })
  }
  return findings
}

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
    const builtInPerfFindings = scanStaticPerfUiRules(ctx.semguardRoot, ctx.url)
    const bin = findSemguardBinary()
    if (!bin) return builtInPerfFindings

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
    if (!trimmed.startsWith("{")) return builtInPerfFindings
    try {
      return [...builtInPerfFindings, ...parseSemguardFindings(trimmed, ctx.url, ctx.semguardRoot)]
    } catch {
      return builtInPerfFindings
    }
  }
}
