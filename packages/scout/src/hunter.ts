import type { ScoutInvariantResult } from "./index"

export type ScoutToolCaller = (name: string, input?: Record<string, unknown>) => Promise<Record<string, unknown>>

export type HuntStep =
  | { readonly kind: "action"; readonly name: string; readonly params: Record<string, unknown>; readonly label: string }
  | { readonly kind: "fault"; readonly rule: Record<string, unknown>; readonly label: string }
  | {
      readonly kind: "concurrent"
      readonly calls: readonly { readonly name: string; readonly params: Record<string, unknown> }[]
      readonly label: string
    }

export type GraphNode = {
  readonly hash: string
  readonly index: number
  readonly failingIds: readonly string[]
  readonly summary: string
}

export type GraphEdge = {
  readonly from: string
  readonly to: string
  readonly label: string
  readonly isFault: boolean
  readonly triggeredFailure: boolean
}

export type ShrunkFinding = {
  readonly fingerprint: string
  readonly invariantId: string
  readonly title: string
  readonly severity: string
  readonly detail: string
  readonly expected: string
  readonly actual: string
  readonly rawStepCount: number
  readonly shrunkStepCount: number
  readonly shrinkAttempts: number
  readonly minimalSteps: readonly HuntStep[]
  readonly stateHash: string
  readonly markdown: string
}

export type HuntReport = {
  readonly durationMs: number
  readonly stepsExecuted: number
  readonly faultsInjected: number
  readonly uniqueStates: number
  readonly nodes: readonly GraphNode[]
  readonly edges: readonly GraphEdge[]
  readonly findings: readonly ShrunkFinding[]
}

export type StateDiffEntry = {
  readonly path: string
  readonly baseline: unknown
  readonly candidate: unknown
}

export type DiffStepResult = {
  readonly stepIndex: number
  readonly label: string
  readonly baselineHash: string
  readonly candidateHash: string
  readonly matched: boolean
  readonly diffs: readonly StateDiffEntry[]
}

export type DifferentialReport = {
  readonly durationMs: number
  readonly stepsRun: number
  readonly divergedCount: number
  readonly steps: readonly DiffStepResult[]
  readonly firstDivergenceStep: number | null
  readonly rawStepsToDivergence: number
  readonly shrunkDivergenceSteps: readonly HuntStep[]
  readonly firstDiffs: readonly StateDiffEntry[]
}

export const diffValues = (
  baseline: unknown,
  candidate: unknown,
  prefix = ""
): StateDiffEntry[] => {
  if (Object.is(baseline, candidate)) return []
  if (
    baseline === null ||
    candidate === null ||
    typeof baseline !== "object" ||
    typeof candidate !== "object"
  ) {
    return [{ path: prefix || "$", baseline, candidate }]
  }
  if (Array.isArray(baseline) || Array.isArray(candidate)) {
    if (!Array.isArray(baseline) || !Array.isArray(candidate)) {
      return [{ path: prefix || "$", baseline, candidate }]
    }
    const maxLen = Math.max(baseline.length, candidate.length)
    const out: StateDiffEntry[] = []
    for (let i = 0; i < maxLen; i++) {
      out.push(...diffValues(baseline[i], candidate[i], `${prefix}[${i}]`))
    }
    return out
  }
  const bObj = baseline as Record<string, unknown>
  const cObj = candidate as Record<string, unknown>
  const keys = new Set([...Object.keys(bObj), ...Object.keys(cObj)])
  const out: StateDiffEntry[] = []
  for (const key of Array.from(keys).sort()) {
    const nextPath = prefix ? `${prefix}.${key}` : key
    out.push(...diffValues(bObj[key], cObj[key], nextPath))
  }
  return out
}

const executeStep = async (call: ScoutToolCaller, step: HuntStep): Promise<void> => {
  if (step.kind === "fault") {
    await call("diag_fault", step.rule)
    return
  }
  if (step.kind === "concurrent") {
    await Promise.all(
      step.calls.map((c) => call("diag_action", { name: c.name, params: c.params }))
    )
    return
  }
  await call("diag_action", { name: step.name, params: step.params })
}

const formatStepLabel = (step: HuntStep): string => step.label

export const shrinkTrace = async (
  call: ScoutToolCaller,
  trace: readonly HuntStep[],
  reproduces: () => Promise<boolean>
): Promise<{ readonly minimal: readonly HuntStep[]; readonly attempts: number }> => {
  let current = [...trace]
  let attempts = 0

  const testCandidate = async (candidate: readonly HuntStep[]): Promise<boolean> => {
    attempts++
    await call("diag_action", { name: "__reset__" })
    for (const step of candidate) {
      await executeStep(call, step)
    }
    return reproduces()
  }

  for (let i = current.length - 1; i >= 0; i--) {
    const single = [current[i]!]
    if (await testCandidate(single)) {
      return { minimal: single, attempts }
    }
  }

  let changed = true
  while (changed && current.length > 1) {
    changed = false
    for (let i = 0; i < current.length; i++) {
      const without = [...current.slice(0, i), ...current.slice(i + 1)]
      if (without.length === 0) continue
      if (await testCandidate(without)) {
        current = without
        changed = true
        break
      }
    }
  }

  return { minimal: current, attempts }
}

const buildFindingMarkdown = (
  inv: ScoutInvariantResult,
  rawStepCount: number,
  minimalSteps: readonly HuntStep[],
  stateHash: string
): string => {
  const lines = [
    `## [${inv.id}] ${inv.title} (${inv.severity})`,
    `- Shrunk trace: **${rawStepCount} exploration steps -> ${minimalSteps.length} minimal step(s)**`,
    `- Failing state hash: \`${stateHash}\``,
    `- Expected: ${inv.expected}`,
    `- Actual: ${inv.actual}`,
    `- Detail: ${inv.detail}`,
    "",
    "### Minimal reproducer",
    ...minimalSteps.map((s, idx) => `${idx + 1}. \`${formatStepLabel(s)}\``)
  ]
  return lines.join("\n")
}

export type HuntOptions = {
  readonly steps?: readonly HuntStep[]
  readonly onProgress?: (progress: {
    readonly nodes: readonly GraphNode[]
    readonly edges: readonly GraphEdge[]
    readonly stepsExecuted: number
    readonly faultsInjected: number
  }) => void
}

export const defaultHuntPlan = (): readonly HuntStep[] => [
  { kind: "action", name: "select_filter", params: { tag: "all" }, label: "select_filter(all)" },
  { kind: "action", name: "set_billing", params: { cycle: "annual" }, label: "set_billing(annual)" },
  { kind: "action", name: "set_billing", params: { cycle: "monthly" }, label: "set_billing(monthly)" },
  { kind: "action", name: "select_filter", params: { tag: "security" }, label: "select_filter(security)" },
  { kind: "action", name: "apply_coupon", params: { code: "SAVE50" }, label: "apply_coupon(SAVE50)" },
  {
    kind: "fault",
    rule: { id: "race_slow_security", match: "/api/catalog?tag=security", delayMs: 140, once: true },
    label: "fault(delay 140ms /api/catalog?tag=security)"
  },
  {
    kind: "concurrent",
    calls: [
      { name: "select_filter", params: { tag: "security" } },
      { name: "select_filter", params: { tag: "pro" } }
    ],
    label: "race(select_filter(security) || select_filter(pro))"
  },
  {
    kind: "fault",
    rule: { id: "chaos_catalog_500", match: "/api/catalog", status: 500, once: true },
    label: "fault(HTTP 500 /api/catalog)"
  },
  { kind: "action", name: "select_filter", params: { tag: "pro" }, label: "select_filter(pro)" },
  {
    kind: "concurrent",
    calls: [
      { name: "submit_checkout", params: {} },
      { name: "submit_checkout", params: {} }
    ],
    label: "race(submit_checkout || submit_checkout)"
  }
]

const summarizeState = (state: Record<string, unknown>): string => {
  const parts: string[] = []
  if (typeof state.appliedCoupon === "string") parts.push(`coupon:${state.appliedCoupon}`)
  if (typeof state.billingCycle === "string") parts.push(state.billingCycle)
  if (typeof state.selectedFilter === "string") parts.push(`tab:${state.selectedFilter}`)
  if (typeof state.submittedOrderCount === "number" && state.submittedOrderCount > 0) {
    parts.push(`orders:${state.submittedOrderCount}`)
  }
  return parts.join(" · ") || "initial"
}

export const runCoverageHunt = async (
  call: ScoutToolCaller,
  options: HuntOptions = {}
): Promise<HuntReport> => {
  const started = performance.now()
  const plan = options.steps ?? defaultHuntPlan()

  await call("diag_action", { name: "__reset__" })

  const nodeMap = new Map<string, GraphNode>()
  const edges: GraphEdge[] = []
  const history: HuntStep[] = []
  const discoveredByInvariant = new Map<
    string,
    { inv: ScoutInvariantResult; trace: readonly HuntStep[]; stateHash: string }
  >()

  const recordNode = async (): Promise<{ hash: string; checks: ScoutInvariantResult[] }> => {
    const stateRes = await call("diag_state", {})
    const invRes = await call("diag_invariants", {})
    const hash = String(stateRes.stateHash ?? "00000000")
    const checks = Array.isArray(invRes.checks) ? (invRes.checks as ScoutInvariantResult[]) : []
    const failingIds = checks.filter((c) => !c.ok).map((c) => c.id)
    const stateObj = (stateRes.state ?? {}) as Record<string, unknown>

    if (!nodeMap.has(hash)) {
      nodeMap.set(hash, {
        hash,
        index: nodeMap.size,
        failingIds,
        summary: summarizeState(stateObj)
      })
    } else if (failingIds.length > 0) {
      const existing = nodeMap.get(hash)!
      const merged = Array.from(new Set([...existing.failingIds, ...failingIds]))
      nodeMap.set(hash, { ...existing, failingIds: merged })
    }
    return { hash, checks }
  }

  let current = await recordNode()
  let stepsExecuted = 0
  let faultsInjected = 0

  for (const step of plan) {
    if (step.kind === "fault") faultsInjected++
    await executeStep(call, step)
    history.push(step)
    stepsExecuted++

    const next = await recordNode()
    const failing = next.checks.filter((c) => !c.ok)
    const newlyFound: ScoutInvariantResult[] = []
    for (const inv of failing) {
      if (!discoveredByInvariant.has(inv.id)) {
        discoveredByInvariant.set(inv.id, {
          inv,
          trace: [...history],
          stateHash: next.hash
        })
        newlyFound.push(inv)
      }
    }

    edges.push({
      from: current.hash,
      to: next.hash,
      label: step.label,
      isFault: step.kind === "fault" || step.kind === "concurrent",
      triggeredFailure: newlyFound.length > 0
    })

    current = next
    options.onProgress?.({
      nodes: Array.from(nodeMap.values()),
      edges: [...edges],
      stepsExecuted,
      faultsInjected
    })
  }

  const findings: ShrunkFinding[] = []
  for (const [invariantId, hit] of discoveredByInvariant.entries()) {
    const shrunk = await shrinkTrace(call, hit.trace, async () => {
      const invRes = await call("diag_invariants", {})
      const ids = Array.isArray(invRes.failingIds) ? (invRes.failingIds as string[]) : []
      return ids.includes(invariantId)
    })

    findings.push({
      fingerprint: `${invariantId}@${hit.stateHash}`,
      invariantId,
      title: hit.inv.title,
      severity: hit.inv.severity,
      detail: hit.inv.detail,
      expected: hit.inv.expected,
      actual: hit.inv.actual,
      rawStepCount: hit.trace.length,
      shrunkStepCount: shrunk.minimal.length,
      shrinkAttempts: shrunk.attempts,
      minimalSteps: shrunk.minimal,
      stateHash: hit.stateHash,
      markdown: buildFindingMarkdown(hit.inv, hit.trace.length, shrunk.minimal, hit.stateHash)
    })
  }

  await call("diag_action", { name: "__reset__" })
  for (const step of plan) {
    await executeStep(call, step)
  }

  return {
    durationMs: Math.max(1, Math.round(performance.now() - started)),
    stepsExecuted,
    faultsInjected,
    uniqueStates: nodeMap.size,
    nodes: Array.from(nodeMap.values()),
    edges,
    findings
  }
}

export const runDifferentialOracle = async (
  baselineCall: ScoutToolCaller,
  candidateCall: ScoutToolCaller,
  plan: readonly HuntStep[] = defaultHuntPlan()
): Promise<DifferentialReport> => {
  const started = performance.now()
  await Promise.all([
    baselineCall("diag_action", { name: "__reset__" }),
    candidateCall("diag_action", { name: "__reset__" })
  ])

  const steps: DiffStepResult[] = []
  let firstDivergenceStep: number | null = null
  let firstDiffs: StateDiffEntry[] = []
  const prefixTrace: HuntStep[] = []

  for (let i = 0; i < plan.length; i++) {
    const step = plan[i]!
    await Promise.all([executeStep(baselineCall, step), executeStep(candidateCall, step)])
    prefixTrace.push(step)

    const [bRes, cRes] = await Promise.all([
      baselineCall("diag_state", {}),
      candidateCall("diag_state", {})
    ])

    const bHash = String(bRes.stateHash ?? "")
    const cHash = String(cRes.stateHash ?? "")
    const diffs = diffValues(bRes.state, cRes.state)
    const matched = diffs.length === 0

    if (!matched && firstDivergenceStep === null) {
      firstDivergenceStep = i + 1
      firstDiffs = diffs
    }

    steps.push({
      stepIndex: i + 1,
      label: step.label,
      baselineHash: bHash,
      candidateHash: cHash,
      matched,
      diffs
    })
  }

  let shrunkDivergenceSteps: readonly HuntStep[] = []
  let rawStepsToDivergence = 0
  if (firstDivergenceStep !== null) {
    const rawSlice = plan.slice(0, firstDivergenceStep)
    rawStepsToDivergence = rawSlice.length

    const testDiff = async (candidateSteps: readonly HuntStep[]): Promise<boolean> => {
      await Promise.all([
        baselineCall("diag_action", { name: "__reset__" }),
        candidateCall("diag_action", { name: "__reset__" })
      ])
      for (const s of candidateSteps) {
        await Promise.all([executeStep(baselineCall, s), executeStep(candidateCall, s)])
      }
      const [bRes, cRes] = await Promise.all([
        baselineCall("diag_state", {}),
        candidateCall("diag_state", {})
      ])
      return diffValues(bRes.state, cRes.state).length > 0
    }

    let current = [...rawSlice]
    for (let i = current.length - 1; i >= 0; i--) {
      if (await testDiff([current[i]!])) {
        current = [current[i]!]
        break
      }
    }
    if (current.length > 1) {
      let changed = true
      while (changed && current.length > 1) {
        changed = false
        for (let i = 0; i < current.length; i++) {
          const without = [...current.slice(0, i), ...current.slice(i + 1)]
          if (without.length > 0 && (await testDiff(without))) {
            current = without
            changed = true
            break
          }
        }
      }
    }
    shrunkDivergenceSteps = current
  }

  return {
    durationMs: Math.max(1, Math.round(performance.now() - started)),
    stepsRun: steps.length,
    divergedCount: steps.filter((s) => !s.matched).length,
    steps,
    firstDivergenceStep,
    rawStepsToDivergence,
    shrunkDivergenceSteps,
    firstDiffs
  }
}
