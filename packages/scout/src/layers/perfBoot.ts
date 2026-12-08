import { makeFindingId, severityWeight, shortUrl, type ScoutFinding, type ScoutLayer } from "./types.ts"

interface BootScriptEval {
  readonly url: string
  readonly durationMs: number
  readonly forcedLayoutMs: number
  readonly invokerType: string
}

export const perfBootLayer: ScoutLayer = {
  id: "perf:boot",
  kind: "perf",
  needs: ["dom"],
  beforeNavigate: async ({ page }) => {
    await page
      .addInitScript(() => {
        const w = window as unknown as { __SCOUT_BOOT_EVALS__?: BootScriptEval[] }
        if (w.__SCOUT_BOOT_EVALS__) return
        const evals: BootScriptEval[] = []
        w.__SCOUT_BOOT_EVALS__ = evals
        try {
          if (typeof PerformanceObserver !== "undefined" && PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame")) {
            const obs = new PerformanceObserver((list) => {
              for (const raw of list.getEntries() as any[]) {
                if (Number(raw.startTime ?? 0) > 4000) continue
                for (const s of raw.scripts ?? []) {
                  const invType = String(s.invokerType ?? "")
                  if (invType !== "classic-script" && invType !== "module-script") continue
                  const dur = Math.round(Number(s.duration ?? 0))
                  if (dur < 50) continue
                  evals.push({
                    url: String(s.sourceURL || s.invoker || "inline-script"),
                    durationMs: dur,
                    forcedLayoutMs: Math.round(Number(s.forcedStyleAndLayoutDuration ?? 0)),
                    invokerType: invType
                  })
                }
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
    const evals = (await ctx.page
      .evaluate(() => {
        const w = window as unknown as { __SCOUT_BOOT_EVALS__?: BootScriptEval[] }
        return Array.isArray(w.__SCOUT_BOOT_EVALS__) ? w.__SCOUT_BOOT_EVALS__ : []
      })
      .catch(() => [])) as BootScriptEval[]

    const byUrl = new Map<string, BootScriptEval>()
    for (const ev of evals) {
      const key = shortUrl(ev.url)
      const prev = byUrl.get(key)
      if (!prev || ev.durationMs > prev.durationMs) byUrl.set(key, ev)
    }

    const worst = [...byUrl.values()].sort((a, b) => b.durationMs - a.durationMs)[0]
    if (worst && worst.durationMs >= 80) {
      const label = shortUrl(worst.url)
      const severity = worst.durationMs >= 180 ? "high" : "medium"
      findings.push({
        id: makeFindingId("perf:boot", `script-eval:${label}`),
        layer: "perf:boot",
        kind: "perf",
        severity,
        confidence: 0.93,
        impactScore: Math.round(severityWeight(severity) + Math.min(40, worst.durationMs / 6)),
        title: `Cold-boot script evaluation blocked main thread ${worst.durationMs}ms (${label})`,
        attribution: label,
        detail: `${worst.invokerType} ${label} spent ${worst.durationMs}ms executing during boot (${worst.forcedLayoutMs}ms forced layout, threshold 80ms).`,
        metric: { name: "boot_script_eval_ms", value: worst.durationMs, unit: "ms", threshold: 80 },
        fixHint: `Lazy-load heavy top-level imports in ${label} behind dynamic import() or defer non-critical boot initialization.`,
        verifySpec: {
          url: ctx.url,
          layer: "perf:boot",
          checkId: `script-eval:${label}`,
          baselineValue: worst.durationMs
        }
      })
    }

    return findings
  }
}
