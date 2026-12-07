import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { ScoutFinding } from "./layers/types.ts"

export interface SynthesizedGuard {
  readonly id: string
  readonly originFindingId: string
  readonly originLayer: string
  readonly kind: "static-pattern" | "spock-invariant" | "unit-test"
  readonly summary: string
  readonly pattern?: string
  readonly artifactName: string
  readonly artifactContent: string
}

export interface RatchetManifestEntry {
  readonly id: string
  readonly originFindingId: string
  readonly originLayer: string
  readonly kind: SynthesizedGuard["kind"]
  readonly summary: string
  readonly pattern?: string
  readonly artifactPath: string
  readonly admittedAt: string
  readonly hitCount: number
}

export interface RatchetAdmissionResult {
  readonly admitted: boolean
  readonly reason: string
  readonly guard: SynthesizedGuard
  readonly beforeHits: number
  readonly afterHits: number
  readonly manifestPath: string | null
  readonly layerPath: string | null
}

const collectSourceFiles = (target: string): string[] => {
  if (!existsSync(target)) return []
  const st = statSync(target)
  if (st.isFile()) return [target]
  const out: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      if (entry === "node_modules" || entry === ".git" || entry === ".scout" || entry === "dist") continue
      const full = path.join(dir, entry)
      const fst = statSync(full)
      if (fst.isDirectory()) walk(full)
      else if (/\.(ts|tsx|js|jsx|mjs|html|svelte)$/.test(entry)) out.push(full)
    }
  }
  walk(target)
  return out
}

export const synthesizeGuardFromFinding = (finding: ScoutFinding): SynthesizedGuard => {
  const safeId = finding.id.replace(/[^a-zA-Z0-9_-]/g, "")
  if (finding.layer === "sec:taint") {
    const isInsertAdj = /insertAdjacentHTML/i.test(finding.attribution)
    const isAria = /attr:aria-label/i.test(finding.attribution)
    const pattern = isInsertAdj
      ? "\\.insertAdjacentHTML\\s*\\("
      : isAria
        ? "setAttribute\\s*\\(\\s*['\"]aria-label['\"]"
        : "\\.innerHTML\\s*="
    const ruleLabel = isInsertAdj ? "no-tainted-insertAdjacentHTML" : isAria ? "no-tainted-aria-label" : "no-tainted-innerHTML"
    return {
      id: `ratchet_${safeId}`,
      originFindingId: finding.id,
      originLayer: finding.layer,
      kind: "static-pattern",
      summary: `Permanent static guard [${ruleLabel}] from ${finding.id}: ${finding.title}`,
      pattern,
      artifactName: `${safeId}.json`,
      artifactContent: JSON.stringify(
        {
          id: `ratchet_${safeId}`,
          rule: ruleLabel,
          originFindingId: finding.id,
          pattern,
          fixHint: finding.fixHint ?? "Sanitize or replace unsafe DOM sink."
        },
        null,
        2
      )
    }
  }

  if (finding.layer === "chaos:race") {
    const isDouble = /double_submit/i.test(finding.attribution)
    const spockSpec = isDouble
      ? [
          `model RatchetDoubleSubmit_${safeId} {`,
          `  var in_flight: Int = 0`,
          `  var orders: Int = 0`,
          `  action submit() {`,
          `    require(in_flight == 0)`,
          `    in_flight = in_flight + 1`,
          `    orders = orders + 1`,
          `  }`,
          `  action settle() {`,
          `    require(in_flight > 0)`,
          `    in_flight = in_flight - 1`,
          `  }`,
          `  invariant single_in_flight: in_flight <= 1`,
          `}`
        ].join("\n")
      : [
          `model RatchetSeqGuard_${safeId} {`,
          `  var req_seq: Int = 0`,
          `  var rendered_seq: Int = 0`,
          `  action send() { req_seq = req_seq + 1 }`,
          `  action apply(s: Int) {`,
          `    require(s >= rendered_seq)`,
          `    rendered_seq = s`,
          `  }`,
          `  invariant monotonic_render: rendered_seq <= req_seq`,
          `}`
        ].join("\n")
    return {
      id: `ratchet_${safeId}`,
      originFindingId: finding.id,
      originLayer: finding.layer,
      kind: "spock-invariant",
      summary: `Permanent Spock invariant from ${finding.id}: ${finding.title}`,
      pattern: isDouble ? "addEventListener\\s*\\(\\s*['\"]click['\"]" : "fetch\\s*\\(",
      artifactName: `${safeId}.spock`,
      artifactContent: spockSpec
    }
  }

  return {
    id: `ratchet_${safeId}`,
    originFindingId: finding.id,
    originLayer: finding.layer,
    kind: "static-pattern",
    summary: `Permanent static guard from ${finding.id}: ${finding.title}`,
    pattern: "javascript:|\\.innerHTML\\s*=",
    artifactName: `${safeId}.json`,
    artifactContent: JSON.stringify({ id: `ratchet_${safeId}`, originFindingId: finding.id }, null, 2)
  }
}

export const evaluatePatternGuard = (targetPath: string, pattern: string): number => {
  const re = new RegExp(pattern, "g")
  let hits = 0
  for (const file of collectSourceFiles(targetPath)) {
    const content = readFileSync(file, "utf8")
    const matches = content.match(re)
    if (matches) hits += matches.length
  }
  return hits
}

const renderRatchetLayerPlugin = (entries: readonly RatchetManifestEntry[]): string => {
  const staticRules = entries.filter((e) => e.pattern)
  return `import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const RULES = ${JSON.stringify(staticRules, null, 2)};

const walk = (dir, out = []) => {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".git" || name === ".scout" || name === "dist") continue;
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (/\\.(ts|tsx|js|jsx|mjs|html|svelte)$/.test(name)) out.push(full);
  }
  return out;
};

export default {
  id: "ratchet:guards",
  kind: "bug",
  needs: [],
  async run(ctx) {
    const findings = [];
    const files = walk(process.cwd());
    for (const rule of RULES) {
      const re = new RegExp(rule.pattern);
      for (const file of files) {
        const text = readFileSync(file, "utf8");
        if (re.test(text)) {
          findings.push({
            id: rule.id,
            layer: "ratchet:guards",
            kind: "bug",
            severity: "high",
            confidence: 0.99,
            impactScore: 92,
            title: "Ratchet regression: " + rule.summary,
            attribution: path.relative(process.cwd(), file),
            detail: "Admitted ratchet guard (" + rule.originFindingId + ") fired on " + path.relative(process.cwd(), file),
            fixHint: "Fix regression caught by permanent guard " + rule.id
          });
          break;
        }
      }
    }
    return findings;
  }
};
`
}

export const admitRatchetGuard = (opts: {
  readonly cwd: string
  readonly finding: ScoutFinding
  readonly beforePath: string
  readonly afterPath: string
}): RatchetAdmissionResult => {
  const guard = synthesizeGuardFromFinding(opts.finding)
  const pattern = guard.pattern ?? ""
  const beforeHits = pattern ? evaluatePatternGuard(opts.beforePath, pattern) : 0
  const afterHits = pattern ? evaluatePatternGuard(opts.afterPath, pattern) : 0

  if (beforeHits === 0) {
    return {
      admitted: false,
      reason: `REJECTED (vacuous guard): synthesized guard did not fire on pre-fix target (${opts.beforePath}).`,
      guard,
      beforeHits,
      afterHits,
      manifestPath: null,
      layerPath: null
    }
  }
  if (afterHits > 0) {
    return {
      admitted: false,
      reason: `REJECTED (still failing): synthesized guard still fired ${afterHits}x on post-fix target (${opts.afterPath}).`,
      guard,
      beforeHits,
      afterHits,
      manifestPath: null,
      layerPath: null
    }
  }

  const ratchetDir = path.join(opts.cwd, ".scout", "ratchet")
  const layersDir = path.join(opts.cwd, ".scout", "layers")
  mkdirSync(ratchetDir, { recursive: true })
  mkdirSync(layersDir, { recursive: true })

  const artifactPath = path.join(ratchetDir, guard.artifactName)
  writeFileSync(artifactPath, guard.artifactContent)

  const manifestPath = path.join(ratchetDir, "manifest.json")
  const existing: RatchetManifestEntry[] = existsSync(manifestPath)
    ? (JSON.parse(readFileSync(manifestPath, "utf8")) as RatchetManifestEntry[])
    : []
  const next = existing.filter((e) => e.id !== guard.id)
  next.push({
    id: guard.id,
    originFindingId: guard.originFindingId,
    originLayer: guard.originLayer,
    kind: guard.kind,
    summary: guard.summary,
    ...(guard.pattern ? { pattern: guard.pattern } : {}),
    artifactPath: path.relative(opts.cwd, artifactPath),
    admittedAt: new Date().toISOString(),
    hitCount: beforeHits
  })
  writeFileSync(manifestPath, JSON.stringify(next, null, 2))

  const layerPath = path.join(layersDir, "ratchet.mjs")
  writeFileSync(layerPath, renderRatchetLayerPlugin(next))

  return {
    admitted: true,
    reason: `ADMITTED: guard fired ${beforeHits}x on pre-fix and 0x on post-fix; installed into .scout/layers/ratchet.mjs.`,
    guard,
    beforeHits,
    afterHits,
    manifestPath,
    layerPath
  }
}
