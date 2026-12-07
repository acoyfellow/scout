import {
  buildFailureCapsule,
  compareReplayRuns,
  loadFailureCapsule,
  saveFailureCapsule,
  type ReplayComparison
} from "./capsule.ts"
import {
  computeCanonicalDigest,
  createActorPool,
  createClockController,
  createSeededRng,
  createTargetTracker,
  createTraceBus,
  quiescePage,
  restoreStorage,
  snapshotStorage
} from "./layers/seams.ts"
import type { LayerContext, ScoutFinding, ScoutLayer } from "./layers/types.ts"

export const ALL_SEAM_CAPS = [
  "dom",
  "fetch",
  "network",
  "keyboard",
  "viewport",
  "multipage",
  "clock",
  "targets"
] as const

export const attachFrontierSeams = (page: any, seed: string) => {
  const trace = createTraceBus()
  const { pool: actors, cleanup: cleanupActors } = createActorPool(page, trace)
  const clock = createClockController(page, seed, trace)
  const targets = createTargetTracker(page, trace)
  return {
    trace,
    cleanupActors,
    fields: {
      seed,
      rng: (label: string) => createSeededRng(seed, label),
      clock,
      actors,
      targets,
      trace,
      quiesce: (ms?: number) => quiescePage(page, ms),
      digest: (kind: "aria" | "storage" | "dom" | "styles") => computeCanonicalDigest(page, kind),
      snapshot: () => snapshotStorage(page),
      restore: (snap: { url: string; localStorage: Record<string, string>; sessionStorage: Record<string, string> }) =>
        restoreStorage(page, snap)
    }
  }
}

export const maybeWriteCapsule = async (opts: {
  readonly cwd: string
  readonly page: any
  readonly url: string
  readonly seed: string
  readonly layers: readonly ScoutLayer[]
  readonly trace: ReturnType<typeof createTraceBus>
  readonly findings: readonly ScoutFinding[]
  readonly explicitPath: string | null
  readonly noReceipts: boolean
}): Promise<string | null> => {
  const hasHigh = opts.findings.some((f) => f.severity === "critical" || f.severity === "high")
  if (!opts.explicitPath && (opts.noReceipts || !hasHigh)) return null
  const storage = await snapshotStorage(opts.page)
  const cap = buildFailureCapsule({
    url: opts.url,
    seed: opts.seed,
    layers: opts.layers.map((l) => l.id),
    storage,
    trace: opts.trace.read(),
    findings: opts.findings
  })
  return saveFailureCapsule(opts.cwd, cap, opts.explicitPath)
}

export const runCapsuleDoubleReplay = async (opts: {
  readonly capFile: string
  readonly allLayers: readonly ScoutLayer[]
  readonly resolveLayers: (
    all: readonly ScoutLayer[],
    pack: string | null,
    explicit: readonly string[] | null
  ) => readonly ScoutLayer[]
  readonly runLayers: (
    layers: readonly ScoutLayer[],
    ctx: LayerContext,
    seedFindings: readonly ScoutFinding[]
  ) => Promise<{ findings: readonly ScoutFinding[] }>
  readonly openPage: (
    url: string,
    onReady: (args: { page: any; cdp: any }) => Promise<void>
  ) => Promise<{ page: any; cdp: any; callTool: any; finish: () => Promise<void> }>
  readonly attachNetwork: (page: any) => {
    networkLog: readonly any[]
    wsEvents: readonly any[]
    consoleLog: readonly any[]
    pageErrors: readonly string[]
  }
}): Promise<{ capsule: ReturnType<typeof loadFailureCapsule>; comparison: ReplayComparison; durationMs: number }> => {
  const capsule = loadFailureCapsule(opts.capFile)
  const activeLayers = opts.resolveLayers(opts.allLayers, null, [...capsule.layers])
  const t0 = Date.now()

  const runOnce = async () => {
    const state: { collector: ReturnType<typeof opts.attachNetwork> | null } = { collector: null }
    const session = await opts.openPage(capsule.url, async ({ page, cdp }) => {
      state.collector = opts.attachNetwork(page)
      const caps = new Set<string>(ALL_SEAM_CAPS)
      if (cdp) caps.add("cdp")
      for (const layer of activeLayers) {
        if (layer.beforeNavigate && layer.needs.every((c) => caps.has(c))) {
          await layer.beforeNavigate({ page, cdp, capabilities: caps as any }).catch(() => {})
        }
      }
    })
    const seams = attachFrontierSeams(session.page, capsule.seed)
    try {
      await session.page.waitForTimeout(350)
      const caps = new Set<string>(ALL_SEAM_CAPS)
      if (session.cdp) caps.add("cdp")
      const { findings } = await opts.runLayers(
        activeLayers,
        {
          url: capsule.url,
          page: session.page,
          cdp: session.cdp,
          callTool: session.callTool,
          capabilities: caps as any,
          networkLog: state.collector?.networkLog ?? [],
          wsEvents: state.collector?.wsEvents ?? [],
          consoleLog: state.collector?.consoleLog ?? [],
          pageErrors: state.collector?.pageErrors ?? [],
          ...seams.fields,
          discoveredActions: []
        },
        []
      )
      return { trace: seams.trace.read(), findings }
    } finally {
      await seams.cleanupActors()
      await session.finish()
    }
  }

  const run1 = await runOnce()
  const run2 = await runOnce()
  return {
    capsule,
    comparison: compareReplayRuns(capsule.id, run1, run2),
    durationMs: Date.now() - t0
  }
}
