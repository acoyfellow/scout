import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

export interface RoundtripIssue {
  readonly kind:
    | "reload_state_lost"
    | "bfcache_blocked"
    | "history_back_dead_form"
    | "history_back_stuck_busy"
    | "popstate_route_desync"
  readonly control: string
  readonly detail: string
  readonly fixHint: string
}

const TITLE_BY_KIND: Record<RoundtripIssue["kind"], (control: string) => string> = {
  reload_state_lost: (c) => `Reload lost UI state after interacting with "${c}"`,
  bfcache_blocked: (c) => `Back/Forward cache (bfcache) blocked on ${c}`,
  history_back_dead_form: (c) => `Browser Back left form control dead/locked (${c})`,
  history_back_stuck_busy: (c) => `Browser Back left submit control stuck in busy/loading state (${c})`,
  popstate_route_desync: (c) => `Browser Back failed to restore previous SPA view (${c})`
}

export const buildRoundtripFindings = (url: string, issues: readonly RoundtripIssue[]): ScoutFinding[] =>
  issues.map((i) => {
    const severity = i.kind === "bfcache_blocked" ? "medium" : "high"
    return {
      id: makeFindingId("state:roundtrip", `${i.kind}:${i.control}`),
      layer: "state:roundtrip",
      kind: "bug",
      severity,
      confidence: 0.95,
      impactScore: Math.round(severityWeight(severity) + 16),
      title: TITLE_BY_KIND[i.kind](i.control),
      attribution: `${i.kind} on ${i.control}`,
      detail: i.detail,
      fixHint: i.fixHint,
      verifySpec: { url, layer: "state:roundtrip", checkId: `${i.kind}:${i.control}` }
    }
  })

interface FormControlSnap {
  readonly key: string
  readonly label: string
  readonly tag: string
  readonly disabled: boolean
  readonly readOnly: boolean
  readonly busy: boolean
  readonly text: string
}

const BUSY_TEXT_RE = /\b(scanning|loading|submitting|saving|sending|processing|working)\b|\.{3}|…/i

const snapshotFormControls = async (page: any): Promise<FormControlSnap[]> =>
  (await page
    .evaluate(() => {
      const isVis = (el: Element) => {
        const s = getComputedStyle(el)
        if (s.display === "none" || s.visibility === "hidden") return false
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0
      }
      const out: Array<{
        key: string
        label: string
        tag: string
        disabled: boolean
        readOnly: boolean
        busy: boolean
        text: string
      }> = []
      const els = Array.from(document.querySelectorAll("form input, form textarea, form select, form button"))
      els.forEach((el, idx) => {
        if (!isVis(el)) return
        const htmlEl = el as HTMLInputElement & HTMLButtonElement
        if (htmlEl.getAttribute("type") === "hidden") return
        const key =
          htmlEl.id
            ? `#${htmlEl.id}`
            : htmlEl.getAttribute("data-testid")
              ? `[data-testid="${htmlEl.getAttribute("data-testid")}"]`
              : `${htmlEl.tagName.toLowerCase()}[${idx}]`
        const label = (
          htmlEl.getAttribute("aria-label") ||
          htmlEl.getAttribute("placeholder") ||
          htmlEl.textContent ||
          key
        )
          .trim()
          .slice(0, 36)
        out.push({
          key,
          label,
          tag: htmlEl.tagName.toLowerCase(),
          disabled: Boolean(htmlEl.disabled),
          readOnly: Boolean(htmlEl.readOnly),
          busy: htmlEl.getAttribute("aria-busy") === "true" || Boolean(htmlEl.closest("[aria-busy='true']")),
          text: (htmlEl.textContent ?? "").trim().slice(0, 40)
        })
      })
      return out
    })
    .catch(() => [])) as FormControlSnap[]

export const diffFormControlsAfterBack = (
  before: readonly FormControlSnap[],
  after: readonly FormControlSnap[]
): RoundtripIssue[] => {
  const issues: RoundtripIssue[] = []
  const afterByKey = new Map(after.map((c) => [c.key, c]))

  for (const prev of before) {
    const curr = afterByKey.get(prev.key)
    if (!curr) continue
    if (!prev.disabled && !prev.readOnly && (curr.disabled || curr.readOnly)) {
      const stuckBusy = curr.busy || BUSY_TEXT_RE.test(curr.text)
      issues.push({
        kind: stuckBusy ? "history_back_stuck_busy" : "history_back_dead_form",
        control: `${curr.key} (${curr.label})`,
        detail: `Control ${curr.key} was interactive before history navigation, but returned ${curr.disabled ? "disabled" : "readOnly"}${curr.text ? ` ("${curr.text}")` : ""} after Back/bfcache restore.`,
        fixHint: `Reset form busy/disabled/readOnly state on window.addEventListener("pageshow", ...) and before programmatic navigation.`
      })
      break
    }
    if (!prev.busy && (curr.busy || (!BUSY_TEXT_RE.test(prev.text) && BUSY_TEXT_RE.test(curr.text)))) {
      issues.push({
        kind: "history_back_stuck_busy",
        control: `${curr.key} (${curr.label})`,
        detail: `Control ${curr.key} remained in a busy/loading state ("${curr.text}") after browser Back/bfcache restore.`,
        fixHint: `Clear loading/busy state on pageshow and before leaving the page so bfcache never freezes a spinner.`
      })
      break
    }
  }
  return issues
}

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

    const initialFormSnap = await snapshotFormControls(ctx.page)
    const initialOrigin = new URL(ctx.url).origin
    const initialUrl = ctx.page.url()
    const initialHeading = (await ctx.page
      .evaluate(() => (document.querySelector("h1")?.textContent ?? "").trim())
      .catch(() => "")) as string

    const navTarget = (await ctx.page
      .evaluate((orig: string) => {
        const isVis = (el: Element) => {
          const s = getComputedStyle(el)
          if (s.display === "none" || s.visibility === "hidden") return false
          const r = el.getBoundingClientRect()
          return r.width > 0 && r.height > 0
        }
        const spaBtn = document.querySelector("[data-testid='nav-docs'], nav button:not([disabled])")
        if (spaBtn && isVis(spaBtn)) {
          const tid = spaBtn.getAttribute("data-testid")
          const txt = (spaBtn.textContent ?? "").trim().slice(0, 28)
          if (tid && !/theme|toggle|sign out|log out/i.test(txt)) {
            return { kind: "spa" as const, selector: `[data-testid="${tid}"]`, label: txt }
          }
        }
        const link = Array.from(document.querySelectorAll("a[href]")).find((a) => {
          if (!isVis(a)) return false
          const href = a.getAttribute("href") ?? ""
          if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("javascript:")) return false
          if (a.getAttribute("target") === "_blank" || a.hasAttribute("download")) return false
          try {
            const u = new URL(href, window.location.href)
            if (u.origin !== orig || u.pathname === window.location.pathname) return false
            return !/\.(md|txt|json|xml|svg|png|jpg|pdf|zip)$/i.test(u.pathname)
          } catch {
            return false
          }
        })
        if (link) {
          return {
            kind: "link" as const,
            href: new URL(link.getAttribute("href")!, window.location.href).href,
            label: (link.textContent ?? link.getAttribute("href") ?? "link").trim().slice(0, 28)
          }
        }
        return null
      }, initialOrigin)
      .catch(() => null)) as
      | { kind: "spa"; selector: string; label: string }
      | { kind: "link"; href: string; label: string }
      | null

    if (navTarget?.kind === "spa") {
      await ctx.page.locator(navTarget.selector).first().click({ timeout: 1800 }).catch(() => {})
      await ctx.page.waitForTimeout(220)
      const afterPushUrl = ctx.page.url()
      const afterPushHeading = (await ctx.page
        .evaluate(() => (document.querySelector("h1")?.textContent ?? "").trim())
        .catch(() => "")) as string
      if (afterPushUrl !== initialUrl) {
        await ctx.page.goBack({ waitUntil: "domcontentloaded", timeout: 4000 }).catch(() => {})
        await ctx.page.waitForTimeout(240)
        const restoredUrl = ctx.page.url()
        const restoredHeading = (await ctx.page
          .evaluate(() => (document.querySelector("h1")?.textContent ?? "").trim())
          .catch(() => "")) as string
        if (
          restoredUrl === initialUrl &&
          initialHeading &&
          afterPushHeading &&
          afterPushHeading !== initialHeading &&
          restoredHeading === afterPushHeading
        ) {
          issues.push({
            kind: "popstate_route_desync",
            control: navTarget.label,
            detail: `Navigating via "${navTarget.label}" pushed ${new URL(afterPushUrl).pathname} and hitting Back returned URL to ${new URL(initialUrl).pathname}, but DOM remained stuck on "${afterPushHeading}" instead of "${initialHeading}".`,
            fixHint: `Listen to window.addEventListener("popstate", ...) and synchronize view state from window.location.pathname.`
          })
        }
      }
    } else if (navTarget?.kind === "link" && initialFormSnap.length > 0) {
      await ctx.page.goto(navTarget.href, { waitUntil: "domcontentloaded", timeout: 5000 }).catch(() => {})
      await ctx.page.waitForTimeout(150)
      await ctx.page.goBack({ waitUntil: "domcontentloaded", timeout: 5000 }).catch(() => {})
      await ctx.page.waitForTimeout(220)
    }

    if (initialFormSnap.length > 0) {
      await ctx.page
        .evaluate(() => {
          try {
            window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }))
          } catch {}
        })
        .catch(() => {})
      await ctx.page.waitForTimeout(100)
      const afterBackSnap = await snapshotFormControls(ctx.page)
      issues.push(...diffFormControlsAfterBack(initialFormSnap, afterBackSnap))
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
        const snap = ctx.snapshot ? await ctx.snapshot() : null
        await ctx.page.reload({ waitUntil: "domcontentloaded" }).catch(() => {})
        if (ctx.quiesce) await ctx.quiesce(250)
        else await ctx.page.waitForTimeout(250)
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
            detail: `Clicking "${bfCheck.label || bfCheck.selector}" mutated ARIA state (${beforeDigest.hash} -> ${afterClickDigest.hash}), but F5 reload reverted it back to ${afterReloadDigest.hash}.`,
            fixHint: `Persist active state for "${bfCheck.label || bfCheck.selector}" in URL query/hash or storage so reload(S) == S.`
          })
        }
        if (snap && ctx.restore) await ctx.restore(snap).catch(() => {})
      }
    }

    return buildRoundtripFindings(ctx.url, issues)
  }
}
