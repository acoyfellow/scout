import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

export interface RoundtripIssue {
  readonly kind: "reload_state_lost" | "bfcache_blocked"
  readonly control: string
  readonly detail: string
  readonly fixHint: string
}

export const buildRoundtripFindings = (url: string, issues: readonly RoundtripIssue[]): ScoutFinding[] =>
  issues.map((i) => ({
    id: makeFindingId("state:roundtrip", `${i.kind}:${i.control}`),
    layer: "state:roundtrip",
    kind: "bug",
    severity: i.kind === "reload_state_lost" ? "high" : "medium",
    confidence: 0.95,
    impactScore: Math.round(severityWeight(i.kind === "reload_state_lost" ? "high" : "medium") + 16),
    title:
      i.kind === "reload_state_lost"
        ? `Reload lost UI state after interacting with "${i.control}"`
        : `Back/Forward cache (bfcache) blocked on ${i.control}`,
    attribution: `${i.kind} on ${i.control}`,
    detail: i.detail,
    fixHint: i.fixHint,
    verifySpec: { url, layer: "state:roundtrip", checkId: `${i.kind}:${i.control}` }
  }))

export const stateRoundtripLayer: ScoutLayer = {
  id: "state:roundtrip",
  kind: "bug",
  needs: ["dom", "network"],
  exclusive: ["network"],
  run: async (ctx) => {
    const issues: RoundtripIssue[] = []
    ctx.trace?.emit("roundtrip:start", { url: ctx.url })

    const docRecord = ctx.networkLog.find((r) => r.resourceType === "document" && !r.isSubframe)
    if (docRecord && /\bno-store\b/i.test(docRecord.cacheControl || "")) {
      issues.push({
        kind: "bfcache_blocked",
        control: new URL(ctx.url).pathname || "/",
        detail: `Document returned Cache-Control: ${docRecord.cacheControl}, preventing instant Back/Forward cache restore.`,
        fixHint: "Use Cache-Control: no-cache or private, max-age=0 instead of no-store on non-sensitive HTML pages."
      })
    }

    const bfCheck = (await ctx.page
      .evaluate(() => {
        const hasUnload = typeof (window as any).onunload === "function"
        const activeFilter = document.querySelector("[data-roundtrip-control], [role='tab'][aria-selected='false'], [data-filter]")
        const getSel = (el: Element | null) => {
          if (!el) return null
          const tid = el.getAttribute("data-testid")
          if (tid) return `[data-testid="${tid}"]`
          if (el.id) return `#${el.id}`
          return null
        }
        return {
          hasUnload,
          selector: getSel(activeFilter),
          label: (activeFilter?.textContent ?? "").trim().slice(0, 32)
        }
      })
      .catch(() => ({ hasUnload: false, selector: null, label: "" }))) as {
      hasUnload: boolean
      selector: string | null
      label: string
    }

    if (bfCheck.hasUnload) {
      issues.push({
        kind: "bfcache_blocked",
        control: "window.onunload",
        detail: "Page registers a window.onunload handler, which disables browser Back/Forward cache.",
        fixHint: "Replace unload listeners with pagehide or visibilitychange."
      })
    }

    if (bfCheck.selector) {
      const beforeDigest = ctx.digest ? await ctx.digest("aria") : null
      const urlBefore = ctx.page.url()
      await ctx.page.locator(bfCheck.selector).first().click({ timeout: 2000 }).catch(() => {})
      if (ctx.quiesce) await ctx.quiesce(180)
      else await ctx.page.waitForTimeout(180)
      const afterClickDigest = ctx.digest ? await ctx.digest("aria") : null
      const urlAfter = ctx.page.url()
      const stateChanged =
        (beforeDigest && afterClickDigest && beforeDigest.hash !== afterClickDigest.hash) || urlAfter !== urlBefore

      if (stateChanged) {
        ctx.trace?.emit("roundtrip:reload", { selector: bfCheck.selector, urlBefore, urlAfter })
        await ctx.page.reload({ waitUntil: "domcontentloaded", timeout: 10000 }).catch(() => {})
        if (ctx.quiesce) await ctx.quiesce(200)
        else await ctx.page.waitForTimeout(200)
        const afterReloadDigest = ctx.digest ? await ctx.digest("aria") : null
        if (
          beforeDigest &&
          afterClickDigest &&
          afterReloadDigest &&
          afterReloadDigest.hash === beforeDigest.hash &&
          afterReloadDigest.hash !== afterClickDigest.hash
        ) {
          issues.push({
            kind: "reload_state_lost",
            control: bfCheck.label || bfCheck.selector,
            detail: `Clicking "${bfCheck.label || bfCheck.selector}" changed UI state (aria ${beforeDigest.hash} -> ${afterClickDigest.hash}), but F5 reload reverted back to default state (${afterReloadDigest.hash}).`,
            fixHint: `Persist active state for "${bfCheck.label || bfCheck.selector}" in URL search params or storage so reload and link-sharing preserve it.`
          })
        }
      }
    }

    return buildRoundtripFindings(ctx.url, issues)
  }
}
