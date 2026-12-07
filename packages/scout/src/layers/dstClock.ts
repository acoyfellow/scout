import { VIRTUAL_CLOCK_INIT_SCRIPT } from "./seams.ts"
import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

export interface ClockFault {
  readonly step: string
  readonly deltaLabel: string
  readonly detail: string
}

export const buildClockFindings = (url: string, seed: string, faults: readonly ClockFault[]): ScoutFinding[] =>
  faults.map((f) => ({
    id: makeFindingId("dst:clock", `${f.step}:${f.deltaLabel}`),
    layer: "dst:clock",
    kind: "bug",
    severity: "high",
    confidence: 0.98,
    impactScore: Math.round(severityWeight("high") + 22),
    title: `Virtual-clock failure at +${f.deltaLabel} (seed=${seed}): ${f.detail.slice(0, 88)}`,
    attribution: `dst:clock +${f.deltaLabel} seed=${seed}`,
    detail: `Advancing virtual clock by +${f.deltaLabel} under seed "${seed}" triggered: ${f.detail}`,
    fixHint: "Guard long-lived refresh timers, midnight/expiry rollovers, and unmounted callbacks against stale state.",
    verifySpec: {
      url,
      layer: "dst:clock",
      checkId: `${f.step}:${f.deltaLabel}`
    }
  }))

export const dstClockLayer: ScoutLayer = {
  id: "dst:clock",
  kind: "bug",
  needs: ["dom", "clock"],
  exclusive: ["clock"],
  beforeNavigate: async ({ page }) => {
    await page.addInitScript(VIRTUAL_CLOCK_INIT_SCRIPT)
    await page.addInitScript(`(() => {
      if (window.__SCOUT_CLOCK__) window.__SCOUT_CLOCK__.install(1767225600000, "scout-v1");
    })();`)
  },
  run: async (ctx) => {
    if (!ctx.clock) return []
    const seed = ctx.seed ?? "scout-v1"
    const faults: ClockFault[] = []

    const steps: readonly { label: string; ms: number }[] = [
      { label: "55m", ms: 55 * 60 * 1000 },
      { label: "24h", ms: 24 * 60 * 60 * 1000 }
    ]

    for (const s of steps) {
      const preErrs = ctx.pageErrors.length
      const preConsoleErrs = ctx.consoleLog.filter((c) => c.type === "error").length
      const adv = await ctx.clock.advance(s.ms)
      await ctx.page.waitForTimeout(120)

      if (adv.errors.length > 0) {
        faults.push({
          step: "timer_throw",
          deltaLabel: s.label,
          detail: adv.errors[0] ?? "Timer callback threw on virtual clock advance"
        })
      } else if (ctx.pageErrors.length > preErrs) {
        faults.push({
          step: "pageerror",
          deltaLabel: s.label,
          detail: ctx.pageErrors[ctx.pageErrors.length - 1] ?? "Uncaught error on virtual clock advance"
        })
      } else {
        const postConsoleErrs = ctx.consoleLog.filter((c) => c.type === "error")
        if (postConsoleErrs.length > preConsoleErrs) {
          faults.push({
            step: "console_error",
            deltaLabel: s.label,
            detail: postConsoleErrs[postConsoleErrs.length - 1]?.text ?? "Console error on virtual clock advance"
          })
        }
      }

      const crashedUi = (await ctx.page
        .evaluate(() => {
          const el = document.querySelector("[data-clock-crash], [data-session-broken]")
          return el ? (el.textContent ?? "Broken state after timer advance").trim() : null
        })
        .catch(() => null)) as string | null

      if (crashedUi) {
        faults.push({ step: "broken_state", deltaLabel: s.label, detail: crashedUi })
      }
    }

    return buildClockFindings(ctx.url, seed, faults)
  }
}
