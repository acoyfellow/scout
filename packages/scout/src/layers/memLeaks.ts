import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

const MUTATION_METER_SCRIPT = `(() => {
  if (window.__SCOUT_MUT__) return;
  let count = 0;
  let startedAt = performance.now();
  const mo = new MutationObserver((records) => { count += records.length; });
  const start = () => {
    if (document.documentElement) {
      mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true });
    }
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
  window.__SCOUT_MUT__ = {
    reset() { count = 0; startedAt = performance.now(); },
    read() {
      const elapsedSec = Math.max(0.2, (performance.now() - startedAt) / 1000);
      return { count, ratePerSec: Math.round(count / elapsedSec) };
    }
  };
})();`

const readMetrics = async (cdp: any): Promise<Record<string, number>> => {
  const res = (await cdp.send("Performance.getMetrics").catch(() => ({ metrics: [] }))) as {
    metrics?: Array<{ name: string; value: number }>
  }
  const map: Record<string, number> = {}
  for (const m of res.metrics ?? []) map[m.name] = m.value
  return map
}

export const memLeaksLayer: ScoutLayer = {
  id: "mem:leaks",
  kind: "both",
  needs: ["cdp", "dom"],
  beforeNavigate: async ({ page, cdp }) => {
    await page.addInitScript(MUTATION_METER_SCRIPT)
    if (cdp) await cdp.send("Performance.enable").catch(() => {})
  },
  run: async (ctx) => {
    const findings: ScoutFinding[] = []
    if (!ctx.cdp) return findings

    const safeActions = ctx.discoveredActions.slice(0, 2)
    const fallbackButtons =
      safeActions.length > 0
        ? []
        : ((await ctx.page
            .evaluate(() =>
              Array.from(document.querySelectorAll("button:not([disabled])"))
                .filter((el) => {
                  const r = el.getBoundingClientRect()
                  const txt = (el.textContent || el.getAttribute("aria-label") || "").trim()
                  return r.width > 4 && r.height > 4 && !/delete|remove|logout|sign out|send|submit/i.test(txt)
                })
                .slice(0, 3)
                .map((el) => {
                  const id = el.id ? `#${el.id}` : ""
                  return id || `button:has-text(${JSON.stringify((el.textContent || "").trim().slice(0, 24))})`
                })
            )
            .catch(() => [])) as string[])
    if (safeActions.length === 0 && fallbackButtons.length === 0) return findings

    const runOneCycle = async () => {
      if (safeActions.length > 0) {
        for (const a of safeActions) {
          await ctx.callTool("diag_action", { name: a.name, params: a.examples?.[0] ?? {} }).catch(() => {})
        }
        await ctx.callTool("diag_action", { name: "__reset__" }).catch(() => {})
      } else {
        for (const sel of fallbackButtons) {
          await ctx.page.locator(sel).first().click({ timeout: 1000 }).catch(() => {})
        }
      }
    }

    await runOneCycle()
    await ctx.page.waitForTimeout(150)
    await ctx.cdp.send("HeapProfiler.collectGarbage").catch(() => {})
    const before = await readMetrics(ctx.cdp)

    const samples: Array<{ nodes: number; listeners: number; heap: number }> = []
    for (let cycle = 0; cycle < 3; cycle++) {
      await runOneCycle()
      await ctx.cdp.send("HeapProfiler.collectGarbage").catch(() => {})
      const m = await readMetrics(ctx.cdp)
      samples.push({
        nodes: m.Nodes ?? 0,
        listeners: m.JSEventListeners ?? 0,
        heap: m.JSHeapUsedSize ?? 0
      })
    }

    const after = samples[samples.length - 1] ?? {
      nodes: before.Nodes ?? 0,
      listeners: before.JSEventListeners ?? 0,
      heap: before.JSHeapUsedSize ?? 0
    }

    const nodeDelta = Math.round(after.nodes - (before.Nodes ?? 0))
    const listenerDelta = Math.round(after.listeners - (before.JSEventListeners ?? 0))
    const heapDeltaMb = Number(((after.heap - (before.JSHeapUsedSize ?? 0)) / (1024 * 1024)).toFixed(2))
    const monotonicNodes =
      samples.length >= 3 && samples[0]!.nodes > (before.Nodes ?? 0) && samples[2]!.nodes > samples[1]!.nodes
    const monotonicListeners =
      samples.length >= 3 &&
      samples[0]!.listeners > (before.JSEventListeners ?? 0) &&
      samples[2]!.listeners > samples[1]!.listeners

    if ((nodeDelta >= 200 && monotonicNodes) || (listenerDelta >= 45 && monotonicListeners) || heapDeltaMb >= 10) {
      const severity = nodeDelta >= 600 || listenerDelta >= 120 || heapDeltaMb >= 20 ? "high" : "medium"
      findings.push({
        id: makeFindingId("mem:leaks", "post-gc-retention"),
        layer: "mem:leaks",
        kind: "bug",
        severity,
        confidence: 0.94,
        impactScore: Math.round(severityWeight(severity) + Math.min(40, nodeDelta / 25 + listenerDelta / 4)),
        title: `Monotonic post-GC leak across 3 cycles: +${nodeDelta} DOM nodes, +${listenerDelta} listeners, +${heapDeltaMb}MB heap`,
        attribution: safeActions.length > 0 ? safeActions.map((a) => a.name).join(" -> ") : fallbackButtons.join(" -> "),
        detail: `After warmup + 3 identical cycles and forced GC, retained Nodes grew monotonically ${before.Nodes ?? 0}->${samples.map((s) => Math.round(s.nodes)).join("->")}, JSEventListeners ${before.JSEventListeners ?? 0}->${samples.map((s) => Math.round(s.listeners)).join("->")}, JSHeap +${heapDeltaMb}MB.`,
        metric: { name: "leaked_nodes_3x", value: nodeDelta, unit: "nodes", threshold: 200 },
        repro: safeActions.map((a) => `warmup + 3x ${a.name} + reset`),
        fixHint: "Clean up event listeners, intervals, and detached DOM references in component unmount / $effect cleanup.",
        verifySpec: {
          url: ctx.url,
          layer: "mem:leaks",
          checkId: "post-gc-retention",
          baselineValue: nodeDelta
        }
      })
    }

    await ctx.page.evaluate(() => {
      const w = window as unknown as { __SCOUT_MUT__?: { reset: () => void } }
      w.__SCOUT_MUT__?.reset()
    })
    await ctx.page.waitForTimeout(450)
    const idleMut = (await ctx.page
      .evaluate(() => {
        const w = window as unknown as { __SCOUT_MUT__?: { read: () => { count: number; ratePerSec: number } } }
        return w.__SCOUT_MUT__ ? w.__SCOUT_MUT__.read() : { count: 0, ratePerSec: 0 }
      })
      .catch(() => ({ count: 0, ratePerSec: 0 }))) as { count: number; ratePerSec: number }

    if (idleMut.ratePerSec >= 120) {
      findings.push({
        id: makeFindingId("mem:leaks", "idle-dom-mutation-storm"),
        layer: "mem:leaks",
        kind: "perf",
        severity: idleMut.ratePerSec >= 400 ? "high" : "medium",
        confidence: 0.9,
        impactScore: Math.round(severityWeight(idleMut.ratePerSec >= 400 ? "high" : "medium") + 20),
        title: `Idle DOM mutation storm: ${idleMut.ratePerSec} mutations/sec with no user input`,
        attribution: "documentElement MutationObserver",
        detail: `Observed ${idleMut.count} DOM mutations during an 800ms idle window (${idleMut.ratePerSec}/sec). Usually caused by runaway timers, reactivity loops, or unthrottled animations.`,
        metric: { name: "idle_mutations_per_sec", value: idleMut.ratePerSec, unit: "mut/s", threshold: 120 },
        fixHint: "Inspect active setInterval / requestAnimationFrame / reactive $effect loops firing while idle.",
        verifySpec: {
          url: ctx.url,
          layer: "mem:leaks",
          checkId: "idle-dom-mutation-storm",
          baselineValue: idleMut.ratePerSec
        }
      })
    }

    return findings
  }
}
