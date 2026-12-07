import { a11yWcagLayer } from "./layers/a11yWcag.ts"
import { memLeaksLayer } from "./layers/memLeaks.ts"
import { secHygieneLayer } from "./layers/secHygiene.ts"
import type { LayerContext, ScoutLayer } from "./layers/types.ts"
import { uiMatrixLayer } from "./layers/uiMatrix.ts"

export interface SelftestProbe {
  readonly layerId: string
  readonly faultName: string
  readonly layer: ScoutLayer
  readonly seed: (ctx: LayerContext) => Promise<void>
  readonly cleanup: (ctx: LayerContext) => Promise<void>
  readonly matches: (titles: readonly string[]) => boolean
}

export interface SelftestProbeResult {
  readonly layerId: string
  readonly faultName: string
  readonly status: "SENSITIVE" | "BLIND" | "ERROR"
  readonly durationMs: number
  readonly caughtTitle: string | null
}

export interface SelftestReport {
  readonly url: string
  readonly durationMs: number
  readonly sensitiveCount: number
  readonly totalProbes: number
  readonly results: readonly SelftestProbeResult[]
}

export const BUILTIN_SELFTEST_PROBES: readonly SelftestProbe[] = [
  {
    layerId: "a11y:wcag",
    faultName: "unnamed-button + missing-alt + low-contrast",
    layer: a11yWcagLayer,
    seed: async (ctx) => {
      await ctx.page.evaluate(() => {
        const wrap = document.createElement("div")
        wrap.id = "__scout_seed_a11y"
        wrap.style.cssText = "position:fixed;top:4px;left:4px;z-index:2147483647;background:#ffffff;padding:4px;"
        const btn = document.createElement("button")
        btn.id = "__scout_seed_unnamed_btn"
        btn.type = "button"
        btn.style.cssText = "width:14px;height:14px;padding:0;background:#ffffff;color:#d4d4d4;"
        const img = document.createElement("img")
        img.id = "__scout_seed_noalt_img"
        img.src = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='20' height='20'/>"
        img.width = 20
        img.height = 20
        wrap.append(btn, img)
        document.body.appendChild(wrap)
      })
    },
    cleanup: async (ctx) => {
      await ctx.page.evaluate(() => document.getElementById("__scout_seed_a11y")?.remove()).catch(() => {})
    },
    matches: (titles) => titles.some((t) => /missing alt|no accessible name|Undersized|Low contrast/i.test(t))
  },
  {
    layerId: "ui:matrix",
    faultName: "horizontal-overflow-2200px",
    layer: uiMatrixLayer,
    seed: async (ctx) => {
      await ctx.page.evaluate(() => {
        const el = document.createElement("div")
        el.id = "__scout_seed_overflow"
        el.style.cssText = "position:absolute;top:0;left:0;width:2200px;height:8px;pointer-events:none;"
        document.body.appendChild(el)
      })
    },
    cleanup: async (ctx) => {
      await ctx.page.evaluate(() => document.getElementById("__scout_seed_overflow")?.remove()).catch(() => {})
    },
    matches: (titles) => titles.some((t) => /overflow/i.test(t))
  },
  {
    layerId: "sec:hygiene",
    faultName: "javascript-uri-link",
    layer: secHygieneLayer,
    seed: async (ctx) => {
      await ctx.page.evaluate(() => {
        const a = document.createElement("a")
        a.id = "__scout_seed_jslink"
        a.href = "javascript:void(0)"
        a.textContent = "Seeded Unsafe Link"
        document.body.appendChild(a)
      })
    },
    cleanup: async (ctx) => {
      await ctx.page.evaluate(() => document.getElementById("__scout_seed_jslink")?.remove()).catch(() => {})
    },
    matches: (titles) => titles.some((t) => /javascript:/i.test(t))
  },
  {
    layerId: "mem:leaks",
    faultName: "idle-dom-mutation-storm",
    layer: memLeaksLayer,
    seed: async (ctx) => {
      await ctx.page.evaluate(() => {
        const el = document.createElement("div")
        el.id = "__scout_seed_storm"
        el.style.cssText = "width:2px;height:2px;"
        document.body.appendChild(el)
        let n = 0
        ;(window as any).__scoutSeedStormTimer = setInterval(() => {
          for (let i = 0; i < 6; i++) el.setAttribute("data-tick", String(++n))
        }, 16)
      })
    },
    cleanup: async (ctx) => {
      await ctx.page
        .evaluate(() => {
          if ((window as any).__scoutSeedStormTimer) clearInterval((window as any).__scoutSeedStormTimer)
          delete (window as any).__scoutSeedStormTimer
          document.getElementById("__scout_seed_storm")?.remove()
        })
        .catch(() => {})
    },
    matches: (titles) => titles.some((t) => /mutation|storm|idle/i.test(t))
  }
]

export const runSelftest = async (
  ctx: LayerContext,
  probes: readonly SelftestProbe[] = BUILTIN_SELFTEST_PROBES
): Promise<SelftestReport> => {
  const started = Date.now()
  const results: SelftestProbeResult[] = []

  for (const probe of probes) {
    const t0 = Date.now()
    try {
      const before = await probe.layer.run(ctx)
      const beforeIds = new Set(before.map((f) => f.id))
      await probe.seed(ctx)
      const after = await probe.layer.run(ctx)
      const added = after.filter((f) => !beforeIds.has(f.id))
      const allTitles = after.map((f) => f.title)
      const addedTitles = added.map((f) => f.title)
      const caught = addedTitles.find((t) => probe.matches([t])) ?? allTitles.find((t) => probe.matches([t])) ?? null
      results.push({
        layerId: probe.layerId,
        faultName: probe.faultName,
        status: caught ? "SENSITIVE" : "BLIND",
        durationMs: Date.now() - t0,
        caughtTitle: caught
      })
    } catch {
      results.push({
        layerId: probe.layerId,
        faultName: probe.faultName,
        status: "ERROR",
        durationMs: Date.now() - t0,
        caughtTitle: null
      })
    } finally {
      await probe.cleanup(ctx)
    }
  }

  return {
    url: ctx.url,
    durationMs: Date.now() - started,
    sensitiveCount: results.filter((r) => r.status === "SENSITIVE").length,
    totalProbes: results.length,
    results
  }
}

export const formatSelftestReport = (report: SelftestReport): string => {
  const lines = [
    `scout selftest ${report.url} (${report.durationMs}ms) — ${report.sensitiveCount}/${report.totalProbes} layers SENSITIVE`,
    ""
  ]
  for (const r of report.results) {
    const badge = r.status === "SENSITIVE" ? "SENSITIVE" : r.status
    lines.push(`  [${badge.padEnd(9)}] ${r.layerId.padEnd(14)} (${r.durationMs}ms)  fault=${r.faultName}`)
    if (r.caughtTitle) lines.push(`              caught: ${r.caughtTitle}`)
  }
  return lines.join("\n")
}
