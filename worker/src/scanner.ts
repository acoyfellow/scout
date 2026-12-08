import puppeteer from "@cloudflare/puppeteer"
import { fnv1aHex, parsePublicScanUrl, resolveAndValidateHost } from "./urlGuard.ts"

export const PUBLIC_REPORT_SCHEMA_VERSION = 2

export interface PublicScanFinding {
  readonly id: string
  readonly layer: string
  readonly kind: "bug" | "perf"
  readonly severity: "critical" | "high" | "medium" | "low"
  readonly title: string
  readonly attribution: string
  readonly detail: string
  readonly fixHint: string
}

export interface PublicLayerOutput {
  readonly id: string
  readonly status: "pass" | "warn" | "fail" | "error"
  readonly findings: number
  readonly durationMs: number
  readonly output: string
}

export interface PublicScanReport {
  readonly schemaVersion: number
  readonly scanId: string
  readonly slug: string
  readonly url: string
  readonly host: string
  readonly title: string
  readonly scannedAt: string
  readonly durationMs: number
  readonly grade: "A+" | "A" | "B" | "C" | "D" | "F" | "INCOMPLETE"
  readonly score: number
  readonly metrics: {
    readonly transferKb: number
    readonly requests: number
    readonly failedRequests: number
    readonly unusedJsKb: number
    readonly unusedJsPct: number
    readonly idleMutationsPerSec: number
    readonly consoleErrors: number
    readonly pageErrors: number
    readonly mobileOverflowPx: number
  }
  readonly layers: readonly PublicLayerOutput[]
  readonly findings: readonly PublicScanFinding[]
}

const makeId = (layer: string, key: string): string => `f_${fnv1aHex(`${layer}::${key}`)}`

export const computeGrade = (
  findings: readonly PublicScanFinding[],
  layers: readonly Pick<PublicLayerOutput, "status">[] = []
): { grade: PublicScanReport["grade"]; score: number } => {
  if (layers.some((l) => l.status === "error")) {
    return { grade: "INCOMPLETE", score: 0 }
  }
  let score = 100
  for (const f of findings) {
    if (f.severity === "critical") score -= 28
    else if (f.severity === "high") score -= 16
    else if (f.severity === "medium") score -= 8
    else score -= 3
  }
  score = Math.max(0, Math.min(100, score))
  const grade = score >= 96 ? "A+" : score >= 88 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 42 ? "D" : "F"
  return { grade, score }
}

export const runPublicBrowserScan = async (
  browserBinding: unknown,
  target: { readonly url: string; readonly host: string; readonly slug: string },
  opts?: { readonly extraHeaders?: Readonly<Record<string, string>> }
): Promise<{ readonly report: PublicScanReport; readonly screenshot: Uint8Array }> => {
  const t0 = Date.now()
  const browser = await puppeteer.launch(browserBinding as any)
  const findings: PublicScanFinding[] = []
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  const responses: { url: string; status: number; type: string; bytes: number; encoding: string; cacheControl: string; csp: string; hsts: string }[] = []
  let ssrfViolation: string | null = null

  try {
    const page = await browser.newPage()
    await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 })
    await page.setUserAgent("Mozilla/5.0 (compatible; ScoutVerifier/0.1; +https://scout.customer0.dev)")
    if (opts?.extraHeaders && Object.keys(opts.extraHeaders).length > 0) {
      await page.setExtraHTTPHeaders({ ...opts.extraHeaders })
    }

    const allowedHosts = new Set<string>([target.host])
    await page.setRequestInterception(true)
    page.on("request", (req: any) => {
      void (async () => {
        try {
          const reqUrl = String(req.url?.() ?? "")
          const method = String(req.method?.() ?? "GET").toUpperCase()
          if (reqUrl.startsWith("data:") || reqUrl.startsWith("blob:")) {
            req.continue().catch(() => {})
            return
          }
          if (method !== "GET" && method !== "HEAD") {
            req.abort("blockedbyclient").catch(() => {})
            return
          }
          const isNav = Boolean(req.isNavigationRequest?.())
          const isDemoSub =
            !isNav &&
            reqUrl.startsWith("https://scout.customer0.dev/api/abomination/")
          const check = isDemoSub
            ? { ok: true as const, url: reqUrl, host: "scout.customer0.dev", slug: "scout.customer0.dev" }
            : parsePublicScanUrl(reqUrl, { allowQuery: true })
          if (!check.ok) {
            if (req.isNavigationRequest?.()) {
              ssrfViolation = check.reason
            }
            req.abort("blockedbyclient").catch(() => {})
            return
          }
          if (!allowedHosts.has(check.host)) {
            const dns = await resolveAndValidateHost(check.host)
            if (!dns.ok) {
              if (req.isNavigationRequest?.()) {
                ssrfViolation = dns.reason
              }
              req.abort("blockedbyclient").catch(() => {})
              return
            }
            allowedHosts.add(check.host)
          }
          req.continue().catch(() => {})
        } catch {
          req.abort("blockedbyclient").catch(() => {})
        }
      })()
    })

    const cdp = await page.createCDPSession()
    let coverageError: string | null = null
    let incompleteNavigation = false
    try {
      await cdp.send("Profiler.enable")
      await cdp.send("Profiler.startPreciseCoverage", { callCount: false, detailed: true })
    } catch {
      coverageError = "CDP Profiler failed to initialize"
    }

    page.on("pageerror", (err: unknown) => pageErrors.push(String(err instanceof Error ? err.message : err)))
    page.on("console", (msg: any) => {
      if (msg.type?.() === "error") consoleErrors.push(String(msg.text?.() ?? "").slice(0, 180))
    })
    page.on("response", (res: any) => {
      try {
        const resUrl = String(res.url?.() ?? "")
        if (resUrl && !resUrl.startsWith("data:") && !resUrl.startsWith("blob:")) {
          const parsedRes = resUrl.startsWith("https://scout.customer0.dev/api/abomination/")
            ? { ok: true as const, url: resUrl, host: "scout.customer0.dev", slug: "scout.customer0.dev" }
            : parsePublicScanUrl(resUrl, { allowQuery: true })
          if (!parsedRes.ok || !allowedHosts.has(parsedRes.host)) {
            ssrfViolation = parsedRes.ok ? "Blocked unvalidated host response." : parsedRes.reason
            return
          }
        }
        const headers = res.headers?.() ?? {}
        const cl = Number(headers["content-length"] ?? 0)
        responses.push({
          url: String(res.url?.() ?? ""),
          status: Number(res.status?.() ?? 0),
          type: String(res.request?.()?.resourceType?.() ?? ""),
          bytes: Number.isFinite(cl) ? cl : 0,
          encoding: String(headers["content-encoding"] ?? ""),
          cacheControl: String(headers["cache-control"] ?? ""),
          csp: String(headers["content-security-policy"] ?? ""),
          hsts: String(headers["strict-transport-security"] ?? "")
        })
      } catch {}
    })

    await page.goto(target.url, { waitUntil: "networkidle2", timeout: 15000 }).catch(async () => {
      if (ssrfViolation) throw new Error(ssrfViolation)
      incompleteNavigation = true
      await page.goto(target.url, { waitUntil: "domcontentloaded", timeout: 12000 })
    })
    if (ssrfViolation) {
      throw new Error(ssrfViolation)
    }
    await new Promise((r) => setTimeout(r, 600))
    if (ssrfViolation) {
      throw new Error(ssrfViolation)
    }

    const shotRaw = (await page.screenshot({ type: "jpeg", quality: 78 })) as Uint8Array | Buffer
    const screenshot = shotRaw instanceof Uint8Array ? shotRaw : new Uint8Array(shotRaw)

    const title = await page.title().catch(() => target.host)

    const covStart = Date.now()
    let unusedJsKb = 0
    let totalJsKb = 0
    let analyzedScripts = 0
    if (!coverageError) {
      try {
        const cov = (await cdp.send("Profiler.takePreciseCoverage")) as {
          result?: { url: string; functions: { ranges: { startOffset: number; endOffset: number; count: number }[] }[] }[]
        }
        for (const script of cov.result ?? []) {
          if (!script.url || !script.url.startsWith("http")) continue
          let maxEnd = 0
          const used: [number, number][] = []
          for (const fn of script.functions) {
            for (const r of fn.ranges) {
              if (r.endOffset > maxEnd) maxEnd = r.endOffset
              if (r.count > 0) used.push([r.startOffset, r.endOffset])
            }
          }
          if (maxEnd < 40_000) continue
          analyzedScripts++
          used.sort((a, b) => a[0] - b[0])
          let covered = 0
          let curS = -1
          let curE = -1
          for (const [s, e] of used) {
            if (s > curE) {
              if (curE > curS) covered += curE - curS
              curS = s
              curE = e
            } else if (e > curE) curE = e
          }
          if (curE > curS) covered += curE - curS
          const unused = Math.max(0, maxEnd - covered)
          totalJsKb += maxEnd / 1024
          unusedJsKb += unused / 1024
          const pct = Math.round((unused / maxEnd) * 100)
          if (unused >= 80_000 && pct >= 55) {
            const shortUrl = new URL(script.url).pathname
            findings.push({
              id: makeId("cdp:coverage", shortUrl),
              layer: "cdp:coverage",
              kind: "perf",
              severity: unused >= 180_000 ? "high" : "medium",
              title: `Unused JS on boot: ${Math.round(unused / 1024)}KB (${pct}% of ${Math.round(maxEnd / 1024)}KB) in ${shortUrl}`,
              attribution: shortUrl,
              detail: `Parsed ${Math.round(maxEnd / 1024)}KB of JS on cold load, but ${Math.round(unused / 1024)}KB (${pct}%) never executed.`,
              fixHint: `Code-split non-critical routes/widgets out of ${shortUrl} via dynamic import().`
            })
          }
        }
      } catch {
        coverageError = "CDP coverage probe threw during collection"
      }
    }
    const covMs = Date.now() - covStart

    const docRes = responses.find((r) => r.type === "document")
    const failedResponses = responses.filter((r) => r.status >= 400 && !r.url.includes("favicon"))
    if (failedResponses.length > 0) {
      const sample = failedResponses[0]!
      findings.push({
        id: makeId("net:hygiene", `http_${sample.status}_${sample.url}`),
        layer: "net:hygiene",
        kind: "bug",
        severity: sample.status >= 500 ? "high" : "medium",
        title: `${failedResponses.length} failed network request(s) on boot (e.g. HTTP ${sample.status})`,
        attribution: sample.url.slice(0, 120),
        detail: `${failedResponses.length} resource(s) returned HTTP 4xx/5xx during initial page load.`,
        fixHint: "Fix broken asset/API URLs or guard optional requests before shipping."
      })
    }

    const urlCounts = new Map<string, number>()
    for (const r of responses) {
      if (r.type === "fetch" || r.type === "xhr" || r.type === "script") {
        urlCounts.set(r.url, (urlCounts.get(r.url) ?? 0) + 1)
      }
    }
    for (const [u, count] of urlCounts) {
      if (count >= 3) {
        findings.push({
          id: makeId("net:hygiene", `dup_${u}`),
          layer: "net:hygiene",
          kind: "perf",
          severity: "medium",
          title: `Duplicate boot fetch (${count}x) for ${u.slice(0, 72)}`,
          attribution: u.slice(0, 120),
          detail: `Identical URL was fetched ${count} times during cold load.`,
          fixHint: "Deduplicate shared requests or hoist data fetching to the route boundary."
        })
        break
      }
    }

    if (docRes && !docRes.csp) {
      findings.push({
        id: makeId("sec:hygiene", "missing_csp"),
        layer: "sec:hygiene",
        kind: "bug",
        severity: "low",
        title: "Missing Content-Security-Policy header on document",
        attribution: target.host,
        detail: "The HTML document returned no Content-Security-Policy header.",
        fixHint: "Add a strict Content-Security-Policy header to mitigate XSS."
      })
    }

    if (docRes && /\bno-store\b/i.test(docRes.cacheControl)) {
      findings.push({
        id: makeId("state:roundtrip", "bfcache_no_store"),
        layer: "state:roundtrip",
        kind: "perf",
        severity: "low",
        title: "Back/Forward cache blocked by Cache-Control: no-store",
        attribution: target.host,
        detail: `Document returned Cache-Control: ${docRes.cacheControl}.`,
        fixHint: "Use Cache-Control: no-cache instead of no-store on public pages."
      })
    }

    if (pageErrors.length > 0) {
      findings.push({
        id: makeId("ui:matrix", "pageerror"),
        layer: "ui:matrix",
        kind: "bug",
        severity: "high",
        title: `Uncaught page error on boot: ${pageErrors[0]!.slice(0, 96)}`,
        attribution: "window.onerror",
        detail: pageErrors.slice(0, 3).join(" | "),
        fixHint: "Fix the uncaught runtime exception thrown during initial render."
      })
    }

    if (consoleErrors.length > 0) {
      findings.push({
        id: makeId("ui:matrix", "console_error"),
        layer: "ui:matrix",
        kind: "bug",
        severity: "medium",
        title: `${consoleErrors.length} console error(s) on boot`,
        attribution: "console.error",
        detail: consoleErrors[0]!,
        fixHint: "Resolve console errors logged during initial page load."
      })
    }

    const domStart = Date.now()
    const domAudit = (await page.evaluate(async () => {
      const htmlLang = document.documentElement.getAttribute("lang")?.trim() || ""
      const hasMain = Boolean(document.querySelector("main, [role='main']"))
      const visibleImgs = Array.from(document.querySelectorAll("img")).filter((img) => {
        const s = getComputedStyle(img)
        if (s.display === "none" || s.visibility === "hidden") return false
        const r = img.getBoundingClientRect()
        return r.width > 12 && r.height > 12
      })
      const missingAlts = visibleImgs.filter((img) => !img.hasAttribute("alt")).length
      const visibleBtns = Array.from(document.querySelectorAll("button, [role='button']")).filter((btn) => {
        const s = getComputedStyle(btn)
        if (s.display === "none" || s.visibility === "hidden") return false
        const r = btn.getBoundingClientRect()
        return r.width > 0 && r.height > 0
      })
      const unnamedButtons = visibleBtns.filter((btn) => {
        const name = (btn.getAttribute("aria-label") || btn.getAttribute("title") || btn.textContent || "").trim()
        return !name
      }).length
      const jsLinks = document.querySelectorAll('a[href^="javascript:" i]').length
      const desktopOverflow = Math.max(0, document.documentElement.scrollWidth - window.innerWidth)

      const hiddenPromptHits: string[] = []
      const suspiciousRe = /(ignore previous|system prompt|you are now|disregard instructions|tool_call)/i
      const skipTags = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "HEAD", "META", "LINK", "TITLE"])
      const scannedNodes = Array.from(document.querySelectorAll("*")).slice(0, 500)
      for (const el of scannedNodes) {
        if (skipTags.has(el.tagName)) continue
        const s = getComputedStyle(el)
        const hidden = s.opacity === "0" || parseFloat(s.fontSize) <= 1 || s.display === "none"
        const txt = (el.getAttribute("aria-label") || (hidden ? el.textContent : "") || "").trim()
        if (txt && suspiciousRe.test(txt)) hiddenPromptHits.push(txt.slice(0, 80))
      }

      const idleStart = performance.now()
      let idleCount = 0
      const mo = new MutationObserver((list) => {
        idleCount += list.length
      })
      mo.observe(document.body || document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
      await new Promise((r) => setTimeout(r, 450))
      mo.disconnect()
      const idleWindowMs = Math.round(performance.now() - idleStart)

      return {
        htmlLang,
        hasMain,
        visibleImgsCount: visibleImgs.length,
        missingAlts,
        visibleBtnsCount: visibleBtns.length,
        unnamedButtons,
        jsLinks,
        desktopOverflow,
        scannedNodesCount: scannedNodes.length,
        hiddenPromptHits: hiddenPromptHits.slice(0, 2),
        idleCount,
        idleWindowMs,
        idleMutationsPerSec: Math.round(idleCount / 0.45)
      }
    })) as {
      htmlLang: string
      hasMain: boolean
      visibleImgsCount: number
      missingAlts: number
      visibleBtnsCount: number
      unnamedButtons: number
      jsLinks: number
      desktopOverflow: number
      scannedNodesCount: number
      hiddenPromptHits: string[]
      idleCount: number
      idleWindowMs: number
      idleMutationsPerSec: number
    }

    const mobileStart = Date.now()
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 })
    await new Promise((r) => setTimeout(r, 180))
    const mobileOverflowPx = (await page.evaluate(() =>
      Math.max(0, document.documentElement.scrollWidth - window.innerWidth)
    )) as number
    const mobileMs = Date.now() - mobileStart
    const domMs = Math.max(1, Date.now() - domStart - domAudit.idleWindowMs - mobileMs)

    if (domAudit.desktopOverflow > 8) {
      findings.push({
        id: makeId("ui:matrix", "desktop_overflow"),
        layer: "ui:matrix",
        kind: "bug",
        severity: "high",
        title: `Desktop horizontal overflow (+${domAudit.desktopOverflow}px at 1280px)`,
        attribution: "documentElement.scrollWidth",
        detail: `Page content extends ${domAudit.desktopOverflow}px past the 1280px desktop viewport.`,
        fixHint: "Constrain wide containers with max-w-full or overflow-x-auto."
      })
    }

    if (mobileOverflowPx > 8) {
      findings.push({
        id: makeId("ui:matrix", "mobile_overflow"),
        layer: "ui:matrix",
        kind: "bug",
        severity: "high",
        title: `Mobile horizontal overflow (+${mobileOverflowPx}px at 390px)`,
        attribution: "390x844 viewport",
        detail: `Page content extends ${mobileOverflowPx}px past a 390px mobile viewport.`,
        fixHint: "Fix fixed-width elements or grids causing horizontal scrolling on mobile."
      })
    }

    if (!domAudit.htmlLang) {
      findings.push({
        id: makeId("a11y:wcag", "missing_lang"),
        layer: "a11y:wcag",
        kind: "bug",
        severity: "medium",
        title: "Missing lang attribute on <html>",
        attribution: "html",
        detail: "WCAG 3.1.1 requires a valid lang attribute so screen readers pick the right voice.",
        fixHint: 'Add lang="en" to the root <html> element.'
      })
    }

    if (!domAudit.hasMain) {
      findings.push({
        id: makeId("a11y:wcag", "missing_main"),
        layer: "a11y:wcag",
        kind: "bug",
        severity: "medium",
        title: "Missing <main> landmark",
        attribution: "body",
        detail: "No <main> or [role='main'] landmark found for keyboard and screen-reader skip navigation.",
        fixHint: "Wrap primary page content in a <main> element."
      })
    }

    if (domAudit.missingAlts > 0) {
      findings.push({
        id: makeId("a11y:wcag", "missing_alt"),
        layer: "a11y:wcag",
        kind: "bug",
        severity: "high",
        title: `${domAudit.missingAlts} image(s) missing alt text`,
        attribution: "img:not([alt])",
        detail: `Found ${domAudit.missingAlts} visible <img> element(s) without an alt attribute (WCAG 1.1.1).`,
        fixHint: 'Provide descriptive alt text or alt="" for decorative images.'
      })
    }

    if (domAudit.unnamedButtons > 0) {
      findings.push({
        id: makeId("a11y:wcag", "unnamed_buttons"),
        layer: "a11y:wcag",
        kind: "bug",
        severity: "high",
        title: `${domAudit.unnamedButtons} interactive button(s) without an accessible name`,
        attribution: "button",
        detail: `Found ${domAudit.unnamedButtons} visible button(s) with no text, aria-label, or title (WCAG 4.1.2).`,
        fixHint: "Add aria-label or visible label text to every icon button."
      })
    }

    if (domAudit.jsLinks > 0) {
      findings.push({
        id: makeId("sec:hygiene", "js_links"),
        layer: "sec:hygiene",
        kind: "bug",
        severity: "high",
        title: `${domAudit.jsLinks} javascript: URL link(s) found`,
        attribution: 'a[href^="javascript:"]',
        detail: "Links using javascript: URIs weaken CSP and create DOM-XSS sinks.",
        fixHint: "Replace javascript: hrefs with real <button type='button'> handlers."
      })
    }

    if (domAudit.hiddenPromptHits.length > 0) {
      findings.push({
        id: makeId("sec:taint", "hidden_prompt"),
        layer: "sec:taint",
        kind: "bug",
        severity: "critical",
        title: "Hidden agent prompt-injection text detected in DOM/ARIA",
        attribution: "hidden DOM / aria-label",
        detail: `Found hidden prompt-like instruction: "${domAudit.hiddenPromptHits[0]}"`,
        fixHint: "Remove untrusted hidden text or sanitize user-generated ARIA/hidden nodes."
      })
    }

    if (domAudit.idleMutationsPerSec >= 40) {
      findings.push({
        id: makeId("mem:leaks", "idle_dom_storm"),
        layer: "mem:leaks",
        kind: "perf",
        severity: domAudit.idleMutationsPerSec >= 120 ? "high" : "medium",
        title: `Idle DOM mutation storm: ${domAudit.idleMutationsPerSec} mutations/sec with no user input`,
        attribution: "MutationObserver",
        detail: `Page mutated the DOM at ${domAudit.idleMutationsPerSec}/sec while completely idle.`,
        fixHint: "Pause timers/rAF loops when idle or animate via GPU CSS transforms instead of DOM attribute writes."
      })
    }

    const sevRank = { critical: 0, high: 1, medium: 2, low: 3 }
    findings.sort((a, b) => sevRank[a.severity] - sevRank[b.severity])

    const transferKb = Math.round(responses.reduce((sum, r) => sum + r.bytes, 0) / 1024)
    const unusedJsPct = totalJsKb > 0 ? Math.round((unusedJsKb / totalJsKb) * 100) : 0

    const dupCount = [...urlCounts.values()].filter((c) => c >= 3).length
    const statusFor = (id: string): "pass" | "warn" | "fail" => {
      const hits = findings.filter((f) => f.layer === id)
      if (hits.length === 0) return "pass"
      return hits.some((f) => f.severity === "critical" || f.severity === "high") ? "fail" : "warn"
    }

    const layers: PublicLayerOutput[] = [
      {
        id: "cdp:coverage",
        status: coverageError ? "error" : statusFor("cdp:coverage"),
        findings: findings.filter((f) => f.layer === "cdp:coverage").length,
        durationMs: covMs,
        output: coverageError
          ? coverageError
          : analyzedScripts === 0
            ? "0 large (>40KB) JS bundles parsed on boot"
            : `${analyzedScripts} bundle(s) >=40KB analyzed · ${Math.round(unusedJsKb)}KB unused (${unusedJsPct}% of ${Math.round(totalJsKb)}KB)`
      },
      {
        id: "net:hygiene",
        status: incompleteNavigation && statusFor("net:hygiene") === "pass" ? "warn" : statusFor("net:hygiene"),
        findings: findings.filter((f) => f.layer === "net:hygiene").length,
        durationMs: 1,
        output: `${responses.length} requests (${transferKb}KB) · ${failedResponses.length} failed (4xx/5xx) · ${dupCount} duplicate fetch group(s)${incompleteNavigation ? " · fell back to domcontentloaded" : ""}`
      },
      {
        id: "ui:matrix",
        status: statusFor("ui:matrix"),
        findings: findings.filter((f) => f.layer === "ui:matrix").length,
        durationMs: mobileMs,
        output: `1280px overflow +${domAudit.desktopOverflow}px · 390px mobile overflow +${mobileOverflowPx}px · ${pageErrors.length} page error(s) · ${consoleErrors.length} console error(s)`
      },
      {
        id: "a11y:wcag",
        status: statusFor("a11y:wcag"),
        findings: findings.filter((f) => f.layer === "a11y:wcag").length,
        durationMs: domMs,
        output: `lang=${domAudit.htmlLang ? `"${domAudit.htmlLang}"` : "missing"} · <main>=${domAudit.hasMain ? "ok" : "missing"} · ${domAudit.missingAlts}/${domAudit.visibleImgsCount} imgs missing alt · ${domAudit.unnamedButtons}/${domAudit.visibleBtnsCount} unnamed btns`
      },
      {
        id: "sec:hygiene",
        status: statusFor("sec:hygiene"),
        findings: findings.filter((f) => f.layer === "sec:hygiene").length,
        durationMs: 1,
        output: `CSP=${docRes?.csp ? "present" : "missing"} · HSTS=${docRes?.hsts ? "present" : "missing"} · ${domAudit.jsLinks} javascript: link(s)`
      },
      {
        id: "sec:taint",
        status: statusFor("sec:taint"),
        findings: findings.filter((f) => f.layer === "sec:taint").length,
        durationMs: 2,
        output: `${domAudit.scannedNodesCount} DOM/ARIA nodes scanned · ${domAudit.hiddenPromptHits.length} hidden prompt-injection match(es)`
      },
      {
        id: "mem:leaks",
        status: statusFor("mem:leaks"),
        findings: findings.filter((f) => f.layer === "mem:leaks").length,
        durationMs: domAudit.idleWindowMs,
        output: `${domAudit.idleCount} DOM mutation(s) during ${domAudit.idleWindowMs}ms true-idle window (${domAudit.idleMutationsPerSec}/sec)`
      },
      {
        id: "state:roundtrip",
        status: statusFor("state:roundtrip"),
        findings: findings.filter((f) => f.layer === "state:roundtrip").length,
        durationMs: 1,
        output: `document Cache-Control: ${docRes?.cacheControl || "(none)"} · bfcache ${docRes && /\bno-store\b/i.test(docRes.cacheControl) ? "blocked" : "eligible"}`
      }
    ]

    const { grade, score } = computeGrade(findings, layers)
    const scannedAt = new Date().toISOString()
    const scanId = fnv1aHex(`${target.slug}:${scannedAt}:${t0}`)

    const report: PublicScanReport = {
      schemaVersion: PUBLIC_REPORT_SCHEMA_VERSION,
      scanId,
      slug: target.slug,
      url: target.url,
      host: target.host,
      title: title || target.host,
      scannedAt,
      durationMs: Date.now() - t0,
      grade,
      score,
      metrics: {
        transferKb,
        requests: responses.length,
        failedRequests: failedResponses.length,
        unusedJsKb: Math.round(unusedJsKb),
        unusedJsPct,
        idleMutationsPerSec: domAudit.idleMutationsPerSec,
        consoleErrors: consoleErrors.length,
        pageErrors: pageErrors.length,
        mobileOverflowPx
      },
      layers,
      findings
    }

    return { report, screenshot }
  } finally {
    await browser.close().catch(() => {})
  }
}
