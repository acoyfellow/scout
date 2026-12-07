import { createHash } from "node:crypto"
import { mkdirSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import type { ScoutFinding, StorageSnapshot, TraceEvent } from "./layers/types.ts"

export interface FailureCapsule {
  readonly schemaVersion: 1
  readonly id: string
  readonly createdAt: string
  readonly url: string
  readonly seed: string
  readonly layers: readonly string[]
  readonly storage: StorageSnapshot
  readonly trace: readonly TraceEvent[]
  readonly findings: readonly {
    readonly id: string
    readonly layer: string
    readonly severity: string
    readonly title: string
  }[]
}

export interface ReplayComparison {
  readonly capsuleId: string
  readonly deterministic: boolean
  readonly firstDivergenceIndex: number | null
  readonly summary: string
  readonly run1FindingIds: readonly string[]
  readonly run2FindingIds: readonly string[]
}

export const buildFailureCapsule = (opts: {
  readonly url: string
  readonly seed: string
  readonly layers: readonly string[]
  readonly storage: StorageSnapshot
  readonly trace: readonly TraceEvent[]
  readonly findings: readonly ScoutFinding[]
}): FailureCapsule => {
  const hash = createHash("sha256")
    .update(`${opts.url}|${opts.seed}|${opts.findings.map((f) => f.id).join(",")}`)
    .digest("hex")
    .slice(0, 10)
  return {
    schemaVersion: 1,
    id: `cap_${hash}`,
    createdAt: new Date().toISOString(),
    url: opts.url,
    seed: opts.seed,
    layers: opts.layers,
    storage: opts.storage,
    trace: opts.trace,
    findings: opts.findings.map((f) => ({
      id: f.id,
      layer: f.layer,
      severity: f.severity,
      title: f.title
    }))
  }
}

export const saveFailureCapsule = (cwd: string, capsule: FailureCapsule, explicitPath?: string | null): string => {
  const target = explicitPath
    ? path.resolve(explicitPath)
    : path.join(cwd, ".scout", "capsules", `${capsule.id}.json`)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, JSON.stringify(capsule, null, 2))
  return target
}

export const loadFailureCapsule = (filePath: string): FailureCapsule =>
  JSON.parse(readFileSync(path.resolve(filePath), "utf8")) as FailureCapsule

const eventSignature = (e: TraceEvent): string => `${e.type}:${JSON.stringify(e.payload)}`

export const compareReplayRuns = (
  capsuleId: string,
  run1: { readonly trace: readonly TraceEvent[]; readonly findings: readonly ScoutFinding[] },
  run2: { readonly trace: readonly TraceEvent[]; readonly findings: readonly ScoutFinding[] }
): ReplayComparison => {
  const ids1 = run1.findings.map((f) => f.id).sort()
  const ids2 = run2.findings.map((f) => f.id).sort()
  const maxEvents = Math.max(run1.trace.length, run2.trace.length)

  for (let i = 0; i < maxEvents; i++) {
    const a = run1.trace[i]
    const b = run2.trace[i]
    if (!a || !b || eventSignature(a) !== eventSignature(b)) {
      return {
        capsuleId,
        deterministic: false,
        firstDivergenceIndex: i + 1,
        summary: `NONDETERMINISTIC DIVERGENCE at trace event #${i + 1}: run1=${a ? a.type : "EOF"} vs run2=${b ? b.type : "EOF"}`,
        run1FindingIds: ids1,
        run2FindingIds: ids2
      }
    }
  }

  if (JSON.stringify(ids1) !== JSON.stringify(ids2)) {
    return {
      capsuleId,
      deterministic: false,
      firstDivergenceIndex: maxEvents + 1,
      summary: `NONDETERMINISTIC FINDINGS: run1=[${ids1.join(",")}] vs run2=[${ids2.join(",")}]`,
      run1FindingIds: ids1,
      run2FindingIds: ids2
    }
  }

  return {
    capsuleId,
    deterministic: true,
    firstDivergenceIndex: null,
    summary: `DETERMINISTIC REPRO (${run1.trace.length} identical trace events, ${ids1.length} finding(s) matched across both replays).`,
    run1FindingIds: ids1,
    run2FindingIds: ids2
  }
}
