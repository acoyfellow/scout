import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

export const framePacingLayer: ScoutLayer = {
  id: "perf:frames",
  kind: "perf",
  needs: ["dom"],
  run: async (ctx) => {
    const findings: ScoutFinding[] = []

    const probePromise = ctx.page
      .evaluate(
        () =>
          new Promise<{
            frames: number
            p50: number
            p95: number
            maxMs: number
            dropped: number
            severe: number
          }>((resolve) => {
            const deltas: number[] = []
            let last = performance.now()
            const endAt = last + 620
            const step = (now: number) => {
              const dt = now - last
              last = now
              if (deltas.length > 0 || dt < 120) deltas.push(dt)
              if (now >= endAt || deltas.length >= 90) {
                const sorted = deltas.slice(1).sort((a, b) => a - b)
                if (sorted.length === 0) {
                  resolve({ frames: 0, p50: 0, p95: 0, maxMs: 0, dropped: 0, severe: 0 })
                  return
                }
                const pct = (p: number) =>
                  Number(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!.toFixed(1))
                resolve({
                  frames: sorted.length,
                  p50: pct(0.5),
                  p95: pct(0.95),
                  maxMs: Number(sorted[sorted.length - 1]!.toFixed(1)),
                  dropped: sorted.filter((d) => d > 34).length,
                  severe: sorted.filter((d) => d >= 80).length
                })
                return
              }
              requestAnimationFrame(step)
            }
            requestAnimationFrame(step)
          })
      )
      .catch(() => null)

    await ctx.page.waitForTimeout(80)
    await ctx.page.mouse.move(640, 400).catch(() => {})
    for (let i = 0; i < 4; i++) {
      await ctx.page.mouse.wheel(0, 260).catch(() => {})
      await ctx.page.waitForTimeout(70)
    }
    await ctx.page.mouse.wheel(0, -1040).catch(() => {})
    await ctx.page.evaluate(() => window.scrollTo(0, 0)).catch(() => {})

    const res = await probePromise
    if (!res || res.frames < 5) return findings

    if ((res.dropped >= 3 && res.p95 >= 36) || res.severe >= 2 || res.maxMs >= 130) {
      const severity = res.severe >= 2 || res.maxMs >= 180 ? "high" : "medium"
      findings.push({
        id: makeFindingId("perf:frames", "scroll-frame-jank"),
        layer: "perf:frames",
        kind: "perf",
        severity,
        confidence: 0.9,
        impactScore: Math.round(severityWeight(severity) + Math.min(45, res.maxMs / 5)),
        title: `Scroll frame jank: p95 ${res.p95}ms, max ${res.maxMs}ms (${res.dropped}/${res.frames} dropped frames <30fps)`,
        attribution: "requestAnimationFrame during wheel scroll",
        detail: `Measured ${res.frames} frames during wheel scroll: p50=${res.p50}ms, p95=${res.p95}ms, max=${res.maxMs}ms, dropped(>34ms)=${res.dropped}, severe(>=80ms)=${res.severe}.`,
        metric: { name: "scroll_frame_p95_ms", value: res.p95, unit: "ms", threshold: 36 },
        fixHint: "Avoid synchronous layout reads or heavy DOM mutations inside scroll/rAF handlers; use content-visibility or virtualize offscreen rows.",
        verifySpec: {
          url: ctx.url,
          layer: "perf:frames",
          checkId: "scroll-frame-jank",
          baselineValue: res.p95
        }
      })
    }

    return findings
  }
}
