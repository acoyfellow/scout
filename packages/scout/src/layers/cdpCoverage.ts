import { makeFindingId, severityWeight, shortUrl, stableAssetKey, type ScoutFinding, type ScoutLayer } from "./types.ts"

interface ScriptRange {
  readonly startOffset: number
  readonly endOffset: number
  readonly count: number
}

interface ScriptCoverageEntry {
  readonly url: string
  readonly functions: readonly { readonly ranges: readonly ScriptRange[] }[]
}

const computeUsedBytes = (entry: ScriptCoverageEntry): { total: number; used: number } => {
  const ranges: ScriptRange[] = []
  let maxEnd = 0
  for (const fn of entry.functions) {
    for (const r of fn.ranges) {
      if (r.endOffset > maxEnd) maxEnd = r.endOffset
      if (r.endOffset > r.startOffset) ranges.push(r)
    }
  }
  if (maxEnd === 0) return { total: 0, used: 0 }

  ranges.sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset)
  const stack: Array<{ end: number; count: number }> = []
  let cursor = 0
  let used = 0

  const advanceTo = (target: number) => {
    while (cursor < target) {
      while (stack.length > 0 && stack[stack.length - 1]!.end <= cursor) stack.pop()
      const top = stack[stack.length - 1]
      const nextStop = top ? Math.min(target, top.end) : target
      if (top && top.count > 0) used += nextStop - cursor
      cursor = nextStop
    }
  }

  for (const r of ranges) {
    advanceTo(r.startOffset)
    while (stack.length > 0 && stack[stack.length - 1]!.end <= r.startOffset) stack.pop()
    stack.push({ end: r.endOffset, count: r.count })
  }
  advanceTo(maxEnd)
  return { total: maxEnd, used: Math.min(maxEnd, used) }
}

export const cdpCoverageLayer: ScoutLayer = {
  id: "cdp:coverage",
  kind: "perf",
  needs: ["cdp"],
  beforeNavigate: async ({ cdp }) => {
    if (!cdp) return
    await cdp.send("Profiler.enable")
    await cdp.send("Profiler.startPreciseCoverage", { callCount: false, detailed: true })
  },
  run: async (ctx) => {
    const findings: ScoutFinding[] = []
    if (!ctx.cdp) return findings

    const covRes = (await ctx.cdp.send("Profiler.takePreciseCoverage").catch(() => ({ result: [] }))) as {
      result?: ScriptCoverageEntry[]
    }
    await ctx.cdp.send("Profiler.stopPreciseCoverage").catch(() => {})

    const byUrl = new Map<string, { total: number; used: number }>()
    for (const script of covRes.result ?? []) {
      if (!script.url || script.url.startsWith("node:") || script.url.startsWith("extensions::")) continue
      const { total, used } = computeUsedBytes(script)
      if (total < 1024) continue
      const prev = byUrl.get(script.url) ?? { total: 0, used: 0 }
      byUrl.set(script.url, { total: prev.total + total, used: prev.used + used })
    }

    for (const [scriptUrl, stats] of byUrl.entries()) {
      const unusedBytes = Math.max(0, stats.total - stats.used)
      const unusedKb = Number((unusedBytes / 1024).toFixed(1))
      const totalKb = Number((stats.total / 1024).toFixed(1))
      const unusedPct = Math.round((unusedBytes / stats.total) * 100)
      if (unusedKb >= 60 && unusedPct >= 45) {
        const severity = unusedKb >= 180 ? "high" : "medium"
        const assetKey = stableAssetKey(scriptUrl)
        findings.push({
          id: makeFindingId("cdp:coverage", `unused-js:${assetKey}`),
          layer: "cdp:coverage",
          kind: "perf",
          severity,
          confidence: 0.95,
          impactScore: Math.round(severityWeight(severity) + Math.min(60, unusedKb / 4)),
          title: `Unused JS on boot: ${unusedKb}KB (${unusedPct}% of ${totalKb}KB) in ${shortUrl(scriptUrl)}`,
          attribution: scriptUrl,
          detail: `Parsed ${totalKb}KB of JS on cold load, but ${unusedKb}KB (${unusedPct}%) never executed during boot or interaction.`,
          metric: { name: "unused_js_kb", value: unusedKb, unit: "KB", threshold: 60 },
          fixHint: `Code-split lazy modals, drawers, and secondary tabs out of ${shortUrl(scriptUrl)} with dynamic import().`,
          verifySpec: {
            url: ctx.url,
            layer: "cdp:coverage",
            checkId: `unused-js:${assetKey}`,
            baselineValue: unusedKb
          }
        })
      }
    }

    const subframeTransfers = new Map<string, { bytes: number; requests: number }>()
    for (const req of ctx.networkLog) {
      if (!req.isSubframe) continue
      const key = shortUrl(req.frameUrl || req.url)
      const prev = subframeTransfers.get(key) ?? { bytes: 0, requests: 0 }
      subframeTransfers.set(key, {
        bytes: prev.bytes + Math.max(req.transferBytes, req.decodedBytes),
        requests: prev.requests + 1
      })
    }

    const iframeMeta = (await ctx.page
      .evaluate(() =>
        Array.from(document.querySelectorAll("iframe")).map((el) => {
          const r = el.getBoundingClientRect()
          const visible = r.width > 2 && r.height > 2 && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth
          return {
            src: el.getAttribute("src") || "(inline)",
            loading: el.getAttribute("loading") || "eager",
            visible
          }
        })
      )
      .catch(() => [])) as Array<{ src: string; loading: string; visible: boolean }>

    const totalSubframeKb = Number(
      (Array.from(subframeTransfers.values()).reduce((sum, x) => sum + x.bytes, 0) / 1024).toFixed(1)
    )
    const totalSubframeReqs = Array.from(subframeTransfers.values()).reduce((sum, x) => sum + x.requests, 0)
    const offscreenEagerIframes = iframeMeta.filter((f) => !f.visible && f.loading !== "lazy")

    if ((iframeMeta.length >= 2 && totalSubframeKb >= 100) || offscreenEagerIframes.length >= 1) {
      const severity = totalSubframeKb >= 220 || offscreenEagerIframes.length >= 2 ? "high" : "medium"
      findings.push({
        id: makeFindingId("cdp:coverage", "subframe-boot-weight"),
        layer: "cdp:coverage",
        kind: "perf",
        severity,
        confidence: 0.92,
        impactScore: Math.round(severityWeight(severity) + Math.min(55, totalSubframeKb / 6)),
        title: `Heavy cold-boot iframes: ${iframeMeta.length} iframe(s), ${totalSubframeKb}KB across ${totalSubframeReqs} req(s)`,
        attribution: iframeMeta.map((f) => shortUrl(f.src)).slice(0, 4).join(", ") || "iframe",
        detail: `${iframeMeta.length} iframe(s) mounted during boot (${offscreenEagerIframes.length} offscreen/hidden with eager loading), downloading ${totalSubframeKb}KB.`,
        metric: { name: "subframe_boot_kb", value: totalSubframeKb, unit: "KB", threshold: 100 },
        fixHint: "Gate hidden/sidebar iframes until expanded or add loading='lazy' / shared runtime bundle.",
        verifySpec: {
          url: ctx.url,
          layer: "cdp:coverage",
          checkId: "subframe-boot-weight",
          baselineValue: totalSubframeKb
        }
      })
    }

    return findings
  }
}
