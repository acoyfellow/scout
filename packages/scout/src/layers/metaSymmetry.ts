import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

export interface SymmetryViolation {
  readonly kind: "body_scroll_locked" | "stray_inert" | "stray_dialog" | "aria_asymmetry"
  readonly pair: string
  readonly detail: string
  readonly fixHint: string
}

export const buildSymmetryFindings = (url: string, hits: readonly SymmetryViolation[]): ScoutFinding[] =>
  hits.map((h) => ({
    id: makeFindingId("meta:symmetry", `${h.kind}:${h.pair}`),
    layer: "meta:symmetry",
    kind: "bug",
    severity: h.kind === "aria_asymmetry" ? "medium" : "high",
    confidence: 0.97,
    impactScore: Math.round(severityWeight(h.kind === "aria_asymmetry" ? "medium" : "high") + 22),
    title:
      h.kind === "body_scroll_locked"
        ? `Metamorphic asymmetry (${h.pair}): close left body scroll locked (overflow:hidden)`
        : h.kind === "stray_inert"
          ? `Metamorphic asymmetry (${h.pair}): close left stray [inert] locking page interaction`
          : h.kind === "stray_dialog"
            ? `Metamorphic asymmetry (${h.pair}): dialog remained mounted/open after close`
            : `Metamorphic asymmetry (${h.pair}): A -> B -> B^-1 did not restore original state`,
    attribution: `${h.kind} on ${h.pair}`,
    detail: h.detail,
    fixHint: h.fixHint,
    verifySpec: { url, layer: "meta:symmetry", checkId: `${h.kind}:${h.pair}` }
  }))

export const metaSymmetryLayer: ScoutLayer = {
  id: "meta:symmetry",
  kind: "bug",
  needs: ["dom"],
  run: async (ctx) => {
    const hits: SymmetryViolation[] = []

    const openers = (await ctx.page
      .evaluate(() => {
        const isVis = (el: Element) => {
          const s = getComputedStyle(el)
          if (s.display === "none" || s.visibility === "hidden") return false
          const r = el.getBoundingClientRect()
          return r.width > 0 && r.height > 0
        }
        const sel = (el: Element) => {
          const tid = el.getAttribute("data-testid")
          if (tid) return `[data-testid="${tid}"]`
          if (el.id) return `#${el.id}`
          return null
        }
        const candidates = Array.from(
          document.querySelectorAll("[data-symmetry-open], button[aria-expanded], button[aria-haspopup='dialog']")
        ).filter(isVis)
        return candidates
          .map((el) => ({
            selector: sel(el),
            label: (el.textContent ?? "").trim().slice(0, 28),
            isToggle: el.hasAttribute("aria-expanded") && !el.hasAttribute("data-symmetry-open")
          }))
          .filter((c) => Boolean(c.selector))
          .slice(0, 3)
      })
      .catch(() => [])) as { selector: string; label: string; isToggle: boolean }[]

    const countVisibleDialogs = async () =>
      (await ctx.page
        .evaluate(() => {
          const ds = Array.from(document.querySelectorAll("dialog[open], [role='dialog']"))
          return ds.filter((d) => {
            const s = getComputedStyle(d)
            if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.05) return false
            if (d.hasAttribute("inert") || d.getAttribute("aria-hidden") === "true" || d.closest("[inert], [aria-hidden='true']")) return false
            const r = d.getBoundingClientRect()
            return r.width > 0 && r.height > 0
          }).length
        })
        .catch(() => 0)) as number

    for (const op of openers) {
      const preStyles = ctx.digest ? await ctx.digest("styles") : null
      const preParsed = preStyles ? (JSON.parse(preStyles.raw) as Record<string, any>) : null
      const preOpenDialogs = await countVisibleDialogs()

      ctx.trace?.emit("symmetry:open", { selector: op.selector })
      await ctx.page.locator(op.selector).first().click({ timeout: 1500 }).catch(() => {})
      if (ctx.quiesce) await ctx.quiesce(120)
      else await ctx.page.waitForTimeout(120)

      if (op.isToggle) {
        ctx.trace?.emit("symmetry:close", { selector: op.selector, via: "toggle" })
        await ctx.page.locator(op.selector).first().click({ timeout: 1500 }).catch(() => {})
      } else {
        const closeSel = (await ctx.page
          .evaluate(() => {
            const isVis = (el: Element) => {
              const s = getComputedStyle(el)
              if (s.display === "none" || s.visibility === "hidden") return false
              const r = el.getBoundingClientRect()
              return r.width > 0 && r.height > 0
            }
            const pool = Array.from(
              document.querySelectorAll(
                "[data-symmetry-close], [role='dialog'] button, dialog button"
              )
            ).filter(isVis)
            const btn =
              pool.find((b) => b.hasAttribute("data-symmetry-close")) ??
              pool.find((b) =>
                /close|cancel|dismiss|✕|×/i.test(`${b.getAttribute("aria-label") ?? ""} ${b.textContent ?? ""}`)
              ) ??
              pool[0]
            if (!btn) return null
            if (btn.id) return `#${btn.id}`
            const tid = btn.getAttribute("data-testid")
            if (tid) return `[data-testid="${tid}"]`
            return null
          })
          .catch(() => null)) as string | null

        if (closeSel) {
          ctx.trace?.emit("symmetry:close", { selector: closeSel, via: "button" })
          await ctx.page.locator(closeSel).first().click({ timeout: 1500 }).catch(() => {})
        } else {
          ctx.trace?.emit("symmetry:close", { via: "Escape" })
          await ctx.page.keyboard.press("Escape").catch(() => {})
        }
      }

      if (ctx.quiesce) await ctx.quiesce(150)
      else await ctx.page.waitForTimeout(150)

      const postStyles = ctx.digest ? await ctx.digest("styles") : null
      const postParsed = postStyles ? (JSON.parse(postStyles.raw) as Record<string, any>) : null
      const pair = op.label || op.selector

      if (preParsed && postParsed) {
        if (
          (postParsed.bodyOverflow === "hidden" && preParsed.bodyOverflow !== "hidden") ||
          (postParsed.bodyOverflowY === "hidden" && preParsed.bodyOverflowY !== "hidden") ||
          (postParsed.htmlOverflow === "hidden" && preParsed.htmlOverflow !== "hidden")
        ) {
          hits.push({
            kind: "body_scroll_locked",
            pair,
            detail: `Opening and closing "${pair}" left overflow:hidden on body/html (before=${preParsed.bodyOverflow}, after=${postParsed.bodyOverflow}), freezing page scroll with 0 console errors.`,
            fixHint: `Restore document.body.style.overflow in the close/unmount cleanup of "${pair}".`
          })
        }
        if (postParsed.inertCount > preParsed.inertCount) {
          hits.push({
            kind: "stray_inert",
            pair,
            detail: `Opening and closing "${pair}" left ${postParsed.inertCount - preParsed.inertCount} stray [inert] element(s) on the page, blocking all user clicks/keyboard input.`,
            fixHint: `Remove the inert attribute from background roots when "${pair}" closes.`
          })
        }
      }

      const openDialogs = await countVisibleDialogs()

      if (!op.isToggle && openDialogs > preOpenDialogs) {
        hits.push({
          kind: "stray_dialog",
          pair,
          detail: `Closing "${pair}" left ${openDialogs} visible dialog(s) still mounted in the DOM.`,
          fixHint: `Ensure the close handler for "${pair}" unmounts or hides the dialog cleanly.`
        })
      }
    }

    return buildSymmetryFindings(ctx.url, hits)
  }
}
