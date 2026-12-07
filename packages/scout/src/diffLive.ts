import type { NetworkRecord, ScoutFinding } from "./layers/types.ts"

export interface LiveRunSnapshot {
  readonly url: string
  readonly findings: readonly ScoutFinding[]
  readonly networkLog: readonly NetworkRecord[]
}

export interface DiffLiveReport {
  readonly prodUrl: string
  readonly previewUrl: string
  readonly durationMs: number
  readonly preExistingCount: number
  readonly flakyMaskedCount: number
  readonly regressions: readonly ScoutFinding[]
  readonly resolved: readonly ScoutFinding[]
  readonly newFailedRequests: readonly { readonly method: string; readonly path: string; readonly status: number }[]
}

const normalizeKey = (f: ScoutFinding): string => {
  const check = f.verifySpec?.checkId ?? f.attribution ?? f.title
  return `${f.layer}::${check}`
    .replace(/https?:\/\/[^/\s]+/g, "<origin>")
    .replace(/-[a-f0-9]{6,12}(\.[a-z0-9]+)$/gi, "-<hash>$1")
    .replace(/\b\d+ms\b/g, "<ms>")
}

const requestSig = (r: NetworkRecord): string => {
  try {
    return `${r.method.toUpperCase()} ${new URL(r.url).pathname}`
  } catch {
    return `${r.method.toUpperCase()} ${r.url}`
  }
}

export const computeDifferentialLiveReport = (
  prodRun1: LiveRunSnapshot,
  prodRun2: LiveRunSnapshot,
  previewRun: LiveRunSnapshot,
  durationMs: number
): DiffLiveReport => {
  const keys1 = new Set(prodRun1.findings.map(normalizeKey))
  const keys2 = new Set(prodRun2.findings.map(normalizeKey))
  const stableProdKeys = new Set<string>()
  const flakyProdKeys = new Set<string>()

  for (const k of new Set([...keys1, ...keys2])) {
    if (keys1.has(k) && keys2.has(k)) stableProdKeys.add(k)
    else flakyProdKeys.add(k)
  }

  const allProdKeys = new Set([...keys1, ...keys2])
  const previewKeys = new Set(previewRun.findings.map(normalizeKey))

  const regressions = previewRun.findings.filter((f) => !allProdKeys.has(normalizeKey(f)))
  const resolved = prodRun1.findings.filter((f) => {
    const k = normalizeKey(f)
    return stableProdKeys.has(k) && !previewKeys.has(k)
  })

  const prodFailedReqs = new Set<string>()
  for (const r of [...prodRun1.networkLog, ...prodRun2.networkLog]) {
    if (r.status >= 400) prodFailedReqs.add(requestSig(r))
  }

  const seenNewFail = new Set<string>()
  const newFailedRequests: { method: string; path: string; status: number }[] = []
  for (const r of previewRun.networkLog) {
    if (r.status < 400) continue
    const sig = requestSig(r)
    if (prodFailedReqs.has(sig) || seenNewFail.has(sig)) continue
    seenNewFail.add(sig)
    const [method, reqPath] = sig.split(" ", 2)
    newFailedRequests.push({ method: method ?? r.method, path: reqPath ?? r.url, status: r.status })
  }

  return {
    prodUrl: prodRun1.url,
    previewUrl: previewRun.url,
    durationMs,
    preExistingCount: stableProdKeys.size,
    flakyMaskedCount: flakyProdKeys.size,
    regressions,
    resolved,
    newFailedRequests
  }
}

export const formatDiffLiveReport = (r: DiffLiveReport): string => {
  const lines = [
    `scout diff-live (${r.durationMs}ms)`,
    `  prod:    ${r.prodUrl}  (2x baseline: ${r.preExistingCount} pre-existing, ${r.flakyMaskedCount} flaky-masked)`,
    `  preview: ${r.previewUrl}`,
    ""
  ]
  if (r.regressions.length === 0 && r.newFailedRequests.length === 0) {
    lines.push("  PASS — 0 new regressions introduced by preview.")
  } else {
    lines.push(
      `  FAIL — ${r.regressions.length} new finding regression(s), ${r.newFailedRequests.length} new failed request(s):`
    )
    for (const f of r.regressions) {
      lines.push(`    • [${f.severity.toUpperCase()}/${f.layer}] ${f.title}`)
      lines.push(`      where: ${f.attribution}`)
      if (f.fixHint) lines.push(`      fix:   ${f.fixHint}`)
    }
    for (const req of r.newFailedRequests) {
      lines.push(`    • [HTTP ${req.status}] ${req.method} ${req.path} (new failure vs prod)`)
    }
  }
  if (r.resolved.length > 0) {
    lines.push(`\n  Resolved vs prod (${r.resolved.length}):`)
    for (const f of r.resolved) lines.push(`    ✓ [${f.layer}] ${f.title}`)
  }
  return lines.join("\n")
}
