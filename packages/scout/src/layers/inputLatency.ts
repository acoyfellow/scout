import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

export const inputLatencyLayer: ScoutLayer = {
  id: "perf:inp",
  kind: "perf",
  needs: ["dom", "keyboard"],
  run: async (ctx) => {
    const findings: ScoutFinding[] = []

    const targets = (await ctx.page
      .evaluate(() => {
        const isSafe = (el: Element) => {
          const s = getComputedStyle(el)
          if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.05) return false
          if (el.closest("[inert], [aria-hidden='true']")) return false
          const r = el.getBoundingClientRect()
          if (r.width < 8 || r.height < 8 || r.top < 0 || r.bottom > window.innerHeight) return false
          const txt = (el.getAttribute("aria-label") || el.textContent || "").trim()
          return !/delete|remove|logout|sign out|send|submit|reset|clear|pay|order/i.test(txt)
        }
        const safeButtons = Array.from(document.querySelectorAll("button:not([disabled]), [role='tab']")).filter(isSafe)
        const stride = safeButtons.length > 6 ? Math.ceil(safeButtons.length / 6) : 1
        const buttons = safeButtons
          .filter((_, idx) => idx % stride === 0)
          .slice(0, 6)
          .map((el) => {
            const r = el.getBoundingClientRect()
            const label = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 32)
            return { kind: "click" as const, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), label }
          })
        const textInputs = Array.from(
          document.querySelectorAll("input:not([disabled]):not([type='hidden']):not([type='submit']):not([type='checkbox']):not([type='radio']), textarea:not([disabled])")
        )
          .filter(isSafe)
          .slice(0, 1)
          .map((el) => {
            const r = el.getBoundingClientRect()
            const label = (el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.tagName).trim().slice(0, 32)
            return { kind: "type" as const, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), label }
          })
        return [...buttons, ...textInputs]
      })
      .catch(() => [])) as Array<{ kind: "click" | "type"; x: number; y: number; label: string }>

    if (targets.length === 0) return findings

    const samples: Array<{ label: string; kind: string; ms: number }> = []
    for (const t of targets) {
      await ctx.page.evaluate(() => {
        const w = window as unknown as { __SCOUT_PERF__?: { markInput: () => void } }
        w.__SCOUT_PERF__?.markInput()
      })
      const t0 = Date.now()
      if (t.kind === "click") {
        await ctx.page.mouse.click(t.x, t.y).catch(() => {})
      } else {
        await ctx.page.mouse.click(t.x, t.y).catch(() => {})
        await ctx.page.keyboard.type("a", { delay: 0 }).catch(() => {})
        await ctx.page.keyboard.press("Backspace").catch(() => {})
      }
      await ctx.page
        .evaluate(() => new Promise<void>((res) => requestAnimationFrame(() => requestAnimationFrame(() => res()))))
        .catch(() => {})
      const ms = Date.now() - t0
      samples.push({ label: t.label, kind: t.kind, ms })
    }

    samples.sort((a, b) => b.ms - a.ms)
    const worst = samples[0]
    if (worst && worst.ms >= 140) {
      const severity = worst.ms >= 240 ? "high" : "medium"
      findings.push({
        id: makeFindingId("perf:inp", `slow-input:${worst.kind}:${worst.label}`),
        layer: "perf:inp",
        kind: "perf",
        severity,
        confidence: 0.9,
        impactScore: Math.round(severityWeight(severity) + Math.min(45, worst.ms / 8)),
        title: `Sluggish ${worst.kind}-to-paint latency: ${worst.ms}ms on "${worst.label}"`,
        attribution: `${worst.kind}:${worst.label}`,
        detail: `Real ${worst.kind} event on "${worst.label}" took ${worst.ms}ms to reach painted frame (threshold 140ms).`,
        metric: { name: "input_to_paint_ms", value: worst.ms, unit: "ms", threshold: 140 },
        fixHint: `Defer heavy synchronous work off the ${worst.kind} handler for "${worst.label}" or yield before non-critical state updates.`,
        verifySpec: {
          url: ctx.url,
          layer: "perf:inp",
          checkId: `slow-input:${worst.kind}:${worst.label}`,
          baselineValue: worst.ms
        }
      })
    }

    return findings
  }
}
