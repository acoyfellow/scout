import { makeFindingId, severityWeight, shortUrl, type ScoutFinding, type ScoutLayer } from "./types.ts"

interface LoafScriptEntry {
  readonly sourceURL: string
  readonly sourceFunctionName: string
  readonly sourceCharPosition: number
  readonly invoker: string
  readonly invokerType: string
  readonly duration: number
  readonly forcedStyleAndLayoutDuration: number
}

interface LoafRecord {
  readonly duration: number
  readonly blockingDuration: number
  readonly forcedStyleAndLayoutDuration: number
  readonly startTime: number
  readonly scripts: readonly LoafScriptEntry[]
}

const classifySource = (url: string): string => {
  if (!url) return "inline-script"
  const nm = url.match(/node_modules\/(@[^/]+\/[^/]+|[^/]+)/)
  if (nm) return `nm:${nm[1]}`
  return shortUrl(url)
}

export const formatLoafBlame = (script: LoafScriptEntry): string => {
  const pkg = classifySource(script.sourceURL)
  const fn = script.sourceFunctionName || script.invoker || script.invokerType || "anonymous"
  const pos = script.sourceCharPosition >= 0 ? `@${script.sourceCharPosition}` : ""
  return `${pkg}${pos} (${fn})`
}

export const perfTraceLayer: ScoutLayer = {
  id: "perf:trace",
  kind: "perf",
  needs: ["dom"],
  beforeNavigate: async ({ page }) => {
    await page
      .addInitScript(() => {
        const w = window as unknown as { __SCOUT_LOAF__?: unknown[] }
        if (w.__SCOUT_LOAF__) return
        const entries: unknown[] = []
        w.__SCOUT_LOAF__ = entries
        try {
          if (typeof PerformanceObserver !== "undefined" && PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame")) {
            const obs = new PerformanceObserver((list) => {
              for (const raw of list.getEntries() as any[]) {
                if (entries.length >= 40) break
                const scripts = Array.isArray(raw.scripts)
                  ? raw.scripts.slice(0, 6).map((s: any) => ({
                      sourceURL: String(s.sourceURL ?? ""),
                      sourceFunctionName: String(s.sourceFunctionName ?? ""),
                      sourceCharPosition: Number(s.sourceCharPosition ?? -1),
                      invoker: String(s.invoker ?? ""),
                      invokerType: String(s.invokerType ?? ""),
                      duration: Math.round(Number(s.duration ?? 0)),
                      forcedStyleAndLayoutDuration: Math.round(Number(s.forcedStyleAndLayoutDuration ?? 0))
                    }))
                  : []
                entries.push({
                  duration: Math.round(Number(raw.duration ?? 0)),
                  blockingDuration: Math.round(Number(raw.blockingDuration ?? 0)),
                  forcedStyleAndLayoutDuration: Math.round(
                    scripts.reduce((sum: number, s: any) => sum + s.forcedStyleAndLayoutDuration, 0)
                  ),
                  startTime: Math.round(Number(raw.startTime ?? 0)),
                  scripts
                })
              }
            })
            obs.observe({ type: "long-animation-frame", buffered: true })
          }
        } catch {}
      })
      .catch(() => {})
  },
  run: async (ctx) => {
    const findings: ScoutFinding[] = []

    const entries = (await ctx.page
      .evaluate(() => {
        const w = window as unknown as { __SCOUT_LOAF__?: LoafRecord[] }
        return Array.isArray(w.__SCOUT_LOAF__) ? w.__SCOUT_LOAF__ : []
      })
      .catch(() => [])) as LoafRecord[]

    if (entries.length === 0) return findings

    let worstReflow: { entry: LoafRecord; script: LoafScriptEntry; ms: number } | null = null
    let worstBlocking: { entry: LoafRecord; script: LoafScriptEntry | null } | null = null

    for (const entry of entries) {
      const topScript = [...entry.scripts].sort((a, b) => b.duration - a.duration)[0] ?? null
      const reflowScript = [...entry.scripts].sort(
        (a, b) => b.forcedStyleAndLayoutDuration - a.forcedStyleAndLayoutDuration
      )[0]

      if (reflowScript && reflowScript.forcedStyleAndLayoutDuration >= 16) {
        if (!worstReflow || reflowScript.forcedStyleAndLayoutDuration > worstReflow.ms) {
          worstReflow = { entry, script: reflowScript, ms: reflowScript.forcedStyleAndLayoutDuration }
        }
      }

      if (entry.duration >= 100 && entry.blockingDuration >= 50) {
        const isBootOnly =
          topScript &&
          (topScript.invokerType === "classic-script" || topScript.invokerType === "module-script") &&
          entry.startTime < 2500
        if (!isBootOnly && (!worstBlocking || entry.duration > worstBlocking.entry.duration)) {
          worstBlocking = { entry, script: topScript }
        }
      }
    }

    if (worstReflow) {
      const blame = formatLoafBlame(worstReflow.script)
      const severity = worstReflow.ms >= 60 ? "high" : "medium"
      findings.push({
        id: makeFindingId("perf:trace", `forced-reflow:${classifySource(worstReflow.script.sourceURL)}`),
        layer: "perf:trace",
        kind: "perf",
        severity,
        confidence: 0.94,
        impactScore: Math.round(severityWeight(severity) + Math.min(45, worstReflow.ms / 2)),
        title: `Forced synchronous layout (${worstReflow.ms}ms) in ${blame}`,
        attribution: blame,
        detail: `Long animation frame (${worstReflow.entry.duration}ms total, ${worstReflow.entry.blockingDuration}ms blocking) spent ${worstReflow.ms}ms in forced style/layout inside ${blame}.`,
        metric: { name: "forced_reflow_ms", value: worstReflow.ms, unit: "ms", threshold: 16 },
        fixHint: `Batch DOM writes before layout reads (offsetHeight/getBoundingClientRect) inside ${blame} or move reads to requestAnimationFrame.`,
        verifySpec: {
          url: ctx.url,
          layer: "perf:trace",
          checkId: `forced-reflow:${classifySource(worstReflow.script.sourceURL)}`,
          baselineValue: worstReflow.ms
        }
      })
    } else if (worstBlocking && worstBlocking.script) {
      const blame = formatLoafBlame(worstBlocking.script)
      const severity = worstBlocking.entry.duration >= 250 ? "high" : "medium"
      findings.push({
        id: makeFindingId("perf:trace", `loaf-blame:${classifySource(worstBlocking.script.sourceURL)}`),
        layer: "perf:trace",
        kind: "perf",
        severity,
        confidence: 0.9,
        impactScore: Math.round(severityWeight(severity) + Math.min(40, worstBlocking.entry.duration / 8)),
        title: `Long animation frame (${worstBlocking.entry.duration}ms) attributed to ${blame}`,
        attribution: blame,
        detail: `Frame blocked main thread for ${worstBlocking.entry.blockingDuration}ms (total ${worstBlocking.entry.duration}ms); top offending script was ${blame} (${worstBlocking.script.duration}ms).`,
        metric: { name: "loaf_duration_ms", value: worstBlocking.entry.duration, unit: "ms", threshold: 140 },
        fixHint: `Yield to the main thread (scheduler.yield / requestAnimationFrame) or move heavy computation out of ${blame}.`,
        verifySpec: {
          url: ctx.url,
          layer: "perf:trace",
          checkId: `loaf-blame:${classifySource(worstBlocking.script.sourceURL)}`,
          baselineValue: worstBlocking.entry.duration
        }
      })
    }

    return findings
  }
}
