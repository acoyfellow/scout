import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

export interface RaceProbeResult {
  readonly kind: "double_submit" | "out_of_order_race" | "unhandled_5xx"
  readonly selector: string
  readonly endpoint: string
  readonly detail: string
  readonly fixHint: string
}

export const buildRaceFindings = (url: string, hits: readonly RaceProbeResult[]): ScoutFinding[] =>
  hits.map((h) => ({
    id: makeFindingId("chaos:race", `${h.kind}:${h.endpoint}:${h.selector}`),
    layer: "chaos:race",
    kind: "bug",
    severity: "high",
    confidence: 0.96,
    impactScore: Math.round(severityWeight("high") + 24),
    title:
      h.kind === "double_submit"
        ? `Double-submit race: 2 concurrent mutations sent to ${h.endpoint}`
        : h.kind === "out_of_order_race"
          ? `Out-of-order response race: stale reply overwrote active view (${h.endpoint})`
          : `Unhandled 500 failure: UI stuck or crashed on ${h.endpoint}`,
    attribution: `${h.kind} on ${h.selector} -> ${h.endpoint}`,
    detail: h.detail,
    fixHint: h.fixHint,
    verifySpec: {
      url,
      layer: "chaos:race",
      checkId: `${h.kind}:${h.endpoint}:${h.selector}`
    }
  }))

const safePath = (rawUrl: string): string => {
  try {
    return new URL(rawUrl).pathname
  } catch {
    return rawUrl.slice(0, 60)
  }
}

export const chaosRaceLayer: ScoutLayer = {
  id: "chaos:race",
  kind: "bug",
  needs: ["dom", "cdp"],
  run: async (ctx) => {
    if (!ctx.cdp) return []
    const hits: RaceProbeResult[] = []

    const candidates = (await ctx.page
      .evaluate(() => {
        const isVis = (el: Element) => {
          const s = getComputedStyle(el)
          if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.1) return false
          const r = el.getBoundingClientRect()
          return r.width > 0 && r.height > 0
        }
        const desc = (el: Element) => {
          const tid = el.getAttribute("data-testid")
          if (tid) return `[data-testid="${tid}"]`
          if (el.id) return `#${el.id}`
          return el.tagName.toLowerCase()
        }
        const buttons = Array.from(document.querySelectorAll("button")).filter(isVis)
        const submitBtn =
          buttons.find((b) => b.hasAttribute("data-race-submit") || b.getAttribute("type") === "submit") ??
          buttons.find((b) =>
            /\b(submit|complete order|checkout|pay|charge|deploy|publish|purchase|confirm|create|save|send|order)\b/i.test(
              b.textContent ?? ""
            )
          )
        const explicitFilters = buttons.filter((b) => b.hasAttribute("data-race-filter"))
        const tablistFilters = Array.from(
          document.querySelectorAll('[role="tablist"] button, button[role="tab"]')
        ).filter(isVis)
        const filterBtns = (explicitFilters.length >= 2 ? explicitFilters : tablistFilters).slice(0, 2)
        return {
          submitSelector: submitBtn ? desc(submitBtn) : null,
          filterSelectors: filterBtns.map((b, idx) => ({
            selector: desc(b) === "button" ? `[role="tablist"] button:nth-of-type(${idx + 1})` : desc(b),
            label: (b.textContent ?? "").trim()
          }))
        }
      })
      .catch(() => ({ submitSelector: null, filterSelectors: [] }))) as {
      submitSelector: string | null
      filterSelectors: { selector: string; label: string }[]
    }

    const cdp = ctx.cdp

    if (candidates.submitSelector) {
      const pausedMut: { requestId: string; url: string; method: string; ts: number }[] = []
      const timers: ReturnType<typeof setTimeout>[] = []
      const onPaused = (ev: any) => {
        const method = String(ev?.request?.method ?? "GET").toUpperCase()
        const reqUrl = String(ev?.request?.url ?? "")
        if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
          pausedMut.push({ requestId: ev.requestId, url: reqUrl, method, ts: Date.now() })
          timers.push(
            setTimeout(() => {
              cdp.send("Fetch.continueRequest", { requestId: ev.requestId }).catch(() => {})
            }, 450)
          )
          return
        }
        cdp.send("Fetch.continueRequest", { requestId: ev.requestId }).catch(() => {})
      }

      try {
        cdp.on("Fetch.requestPaused", onPaused)
        await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] })
        await ctx.page
          .evaluate((sel: string) => {
            const el = document.querySelector(sel) as HTMLButtonElement | null
            if (el) el.click()
          }, candidates.submitSelector)
          .catch(() => {})
        await ctx.page.waitForTimeout(40)
        await ctx.page
          .evaluate((sel: string) => {
            const el = document.querySelector(sel) as HTMLButtonElement | null
            if (el && !el.disabled) el.click()
          }, candidates.submitSelector)
          .catch(() => {})
        await ctx.page.waitForTimeout(650)
      } catch {} finally {
        for (const t of timers) clearTimeout(t)
        cdp.off?.("Fetch.requestPaused", onPaused)
        cdp.removeListener?.("Fetch.requestPaused", onPaused)
        for (const r of pausedMut) {
          await cdp.send("Fetch.continueRequest", { requestId: r.requestId }).catch(() => {})
        }
        await cdp.send("Fetch.disable").catch(() => {})
      }

      const byPath = new Map<string, number>()
      for (const r of pausedMut) {
        const p = `${r.method} ${safePath(r.url)}`
        byPath.set(p, (byPath.get(p) ?? 0) + 1)
      }
      for (const [ep, count] of byPath.entries()) {
        if (count >= 2) {
          hits.push({
            kind: "double_submit",
            selector: candidates.submitSelector,
            endpoint: ep,
            detail: `Rapid double-click on ${candidates.submitSelector} under 550ms network delay dispatched ${count} concurrent ${ep} requests.`,
            fixHint: `Disable ${candidates.submitSelector} while in-flight and attach an idempotency key on ${ep}.`
          })
          break
        }
      }
    }

    if (candidates.filterSelectors.length >= 2) {
      const [firstFilter, secondFilter] = candidates.filterSelectors
      const held: { requestId: string; url: string }[] = []
      let firstCaptured = false
      let secondDone = false
      const onRacePaused = (ev: any) => {
        const reqUrl = String(ev?.request?.url ?? "")
        const resType = String(ev?.resourceType ?? "")
        if ((resType === "Fetch" || resType === "XHR") && !firstCaptured) {
          firstCaptured = true
          held.push({ requestId: ev.requestId, url: reqUrl })
          return
        }
        if (resType === "Fetch" || resType === "XHR") {
          secondDone = true
        }
        cdp.send("Fetch.continueRequest", { requestId: ev.requestId }).catch(() => {})
      }

      try {
        cdp.on("Fetch.requestPaused", onRacePaused)
        await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] })
        await ctx.page.locator(firstFilter!.selector).first().click({ timeout: 2000 }).catch(() => {})
        await ctx.page.waitForTimeout(120)
        await ctx.page.locator(secondFilter!.selector).first().click({ timeout: 2000 }).catch(() => {})
        await ctx.page.waitForTimeout(350)
        const domAfterSecond = await ctx.page
          .evaluate(() => {
            const box = document.querySelector("[data-race-results]") ?? document.body
            return {
              text: (box.textContent ?? "").trim().slice(0, 400),
              tag: box.getAttribute("data-rendered-tag") ?? ""
            }
          })
          .catch(() => ({ text: "", tag: "" }))

        for (const h of held) {
          await cdp.send("Fetch.continueRequest", { requestId: h.requestId }).catch(() => {})
        }
        await ctx.page.waitForTimeout(350)
        const domAfterStale = await ctx.page
          .evaluate(() => {
            const box = document.querySelector("[data-race-results]") ?? document.body
            return {
              text: (box.textContent ?? "").trim().slice(0, 400),
              tag: box.getAttribute("data-rendered-tag") ?? ""
            }
          })
          .catch(() => ({ text: "", tag: "" }))

        if (held.length > 0 && secondDone && domAfterSecond.text && domAfterStale.text !== domAfterSecond.text) {
          hits.push({
            kind: "out_of_order_race",
            selector: `${firstFilter!.selector} -> ${secondFilter!.selector}`,
            endpoint: safePath(held[0]!.url),
            detail: `Older response from ${safePath(held[0]!.url)} arrived after "${secondFilter!.label}" settled and overwrote the rendered results (${domAfterSecond.tag || "newer"} -> ${domAfterStale.tag || "stale"}).`,
            fixHint: "Cancel superseded requests with AbortController or guard state commits with a monotonic request id."
          })
        }
      } catch {} finally {
        cdp.off?.("Fetch.requestPaused", onRacePaused)
        cdp.removeListener?.("Fetch.requestPaused", onRacePaused)
        await cdp.send("Fetch.disable").catch(() => {})
      }
    }

    if (candidates.submitSelector) {
      let failedUrl = ""
      const preErrCount = ctx.pageErrors.length
      const on500 = (ev: any) => {
        const resType = String(ev?.resourceType ?? "")
        const reqUrl = String(ev?.request?.url ?? "")
        if (resType === "Fetch" || resType === "XHR") {
          failedUrl = reqUrl
          cdp
            .send("Fetch.fulfillRequest", {
              requestId: ev.requestId,
              responseCode: 500,
              responseHeaders: [{ name: "content-type", value: "application/json" }],
              body: Buffer.from(JSON.stringify({ error: "scout_injected_500" })).toString("base64")
            })
            .catch(() => {})
          return
        }
        cdp.send("Fetch.continueRequest", { requestId: ev.requestId }).catch(() => {})
      }

      try {
        cdp.on("Fetch.requestPaused", on500)
        await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }] })
        await ctx.page
          .evaluate((sel: string) => {
            const el = document.querySelector(sel) as HTMLButtonElement | null
            if (el && !el.disabled) el.click()
          }, candidates.submitSelector)
          .catch(() => {})
        await ctx.page.waitForTimeout(450)
      } catch {} finally {
        cdp.off?.("Fetch.requestPaused", on500)
        cdp.removeListener?.("Fetch.requestPaused", on500)
        await cdp.send("Fetch.disable").catch(() => {})
      }

      if (failedUrl) {
        const postState = (await ctx.page
          .evaluate(() => {
            const stuckBusy = Boolean(document.querySelector('[aria-busy="true"], [data-loading="true"], .spinner'))
            const hasAlert = Boolean(
              document.querySelector('[role="alert"], [data-error], .error') ||
                /\b(error|failed|try again|unavailable|500)\b/i.test(document.body.innerText ?? "")
            )
            return { stuckBusy, hasAlert }
          })
          .catch(() => ({ stuckBusy: false, hasAlert: true }))) as { stuckBusy: boolean; hasAlert: boolean }

        const newErr = ctx.pageErrors.length > preErrCount
        if (newErr || (postState.stuckBusy && !postState.hasAlert)) {
          hits.push({
            kind: "unhandled_5xx",
            selector: candidates.submitSelector,
            endpoint: safePath(failedUrl),
            detail: newErr
              ? `Injected HTTP 500 on ${safePath(failedUrl)} caused an uncaught page error: ${ctx.pageErrors[ctx.pageErrors.length - 1]}`
              : `Injected HTTP 500 on ${safePath(failedUrl)} left the UI stuck in loading state with no visible error recovery.`,
            fixHint: `Handle !res.ok on ${safePath(failedUrl)}, clear loading state in finally{}, and render a role="alert" error message.`
          })
        }
      }
    }

    return buildRaceFindings(ctx.url, hits)
  }
}
