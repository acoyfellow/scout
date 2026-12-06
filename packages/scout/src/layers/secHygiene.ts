import { makeFindingId, severityWeight, shortUrl, type ScoutFinding, type ScoutLayer } from "./types.ts"

const SECRET_VALUE_RE = /(eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})/
const DEPRECATED_CSP_RE = /\b(navigate-to|block-all-mixed-content|plugin-types|referrer)\b/gi

export const secHygieneLayer: ScoutLayer = {
  id: "sec:hygiene",
  kind: "bug",
  needs: ["dom", "network"],
  run: async (ctx) => {
    const findings: ScoutFinding[] = []

    const badCspHits = new Set<string>()
    for (const r of ctx.networkLog) {
      if (!r.csp) continue
      const matches = r.csp.match(DEPRECATED_CSP_RE)
      if (matches) {
        for (const m of matches) badCspHits.add(`${m.toLowerCase()} on ${shortUrl(r.url)}`)
      }
    }
    for (const c of ctx.consoleLog) {
      if (/Unrecognized Content-Security-Policy directive/i.test(c.text)) {
        badCspHits.add(c.text.slice(0, 100))
      }
    }
    if (badCspHits.size > 0) {
      const items = Array.from(badCspHits)
      findings.push({
        id: makeFindingId("sec:hygiene", `deprecated-csp:${items[0]}`),
        layer: "sec:hygiene",
        kind: "bug",
        severity: "low",
        confidence: 0.98,
        impactScore: severityWeight("low") + 10,
        title: `Deprecated/unrecognized CSP directive (${items.length})`,
        attribution: items[0]!,
        detail: `Browser rejected/ignored CSP directive(s): ${items.slice(0, 3).join("; ")}.`,
        fixHint: "Remove deprecated CSP tokens (e.g. navigate-to) or replace with supported fetch/navigation directives.",
        verifySpec: {
          url: ctx.url,
          layer: "sec:hygiene",
          checkId: `deprecated-csp:${items[0]}`
        }
      })
    }

    const pageIsHttps = ctx.url.startsWith("https://")
    if (pageIsHttps) {
      const mixed = ctx.networkLog.filter((r) => r.url.startsWith("http://") && !r.url.startsWith("http://127.0.0.1") && !r.url.startsWith("http://localhost"))
      if (mixed.length > 0) {
        findings.push({
          id: makeFindingId("sec:hygiene", `mixed-content:${shortUrl(mixed[0]!.url)}`),
          layer: "sec:hygiene",
          kind: "bug",
          severity: "high",
          confidence: 0.99,
          impactScore: severityWeight("high") + 20,
          title: `Mixed insecure HTTP subresource(s) on HTTPS page (${mixed.length})`,
          attribution: mixed[0]!.url,
          detail: `Loaded insecure ${mixed[0]!.url} from HTTPS page ${ctx.url}.`,
          fixHint: "Upgrade subresource URLs to https://.",
          verifySpec: {
            url: ctx.url,
            layer: "sec:hygiene",
            checkId: `mixed-content:${shortUrl(mixed[0]!.url)}`
          }
        })
      }
    }

    const clientAudit = (await ctx.page
      .evaluate(() => {
        const secretLocations: string[] = []
        const re = /(eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|sk-[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16})/
        if (re.test(location.href)) secretLocations.push("window.location")
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i)
            const v = k ? localStorage.getItem(k) || "" : ""
            if (k && re.test(v)) secretLocations.push(`localStorage[${k}]`)
          }
        } catch {}
        const jsLinks = Array.from(document.querySelectorAll("a[href^='javascript:']")).map((a) =>
          (a.textContent || a.getAttribute("href") || "").trim().slice(0, 40)
        )
        return { secretLocations, jsLinks: jsLinks.slice(0, 3) }
      })
      .catch(() => ({ secretLocations: [], jsLinks: [] }))) as {
      secretLocations: string[]
      jsLinks: string[]
    }

    if (clientAudit.secretLocations.length > 0) {
      findings.push({
        id: makeFindingId("sec:hygiene", `client-secret:${clientAudit.secretLocations[0]}`),
        layer: "sec:hygiene",
        kind: "bug",
        severity: "critical",
        confidence: 0.95,
        impactScore: severityWeight("critical") + 25,
        title: `Secret-shaped token exposed in ${clientAudit.secretLocations.join(", ")}`,
        attribution: clientAudit.secretLocations[0]!,
        detail: `Found JWT/API key pattern in client-readable storage/URL (${clientAudit.secretLocations.join(", ")}).`,
        fixHint: "Move session tokens into HttpOnly, Secure cookies instead of URL params or localStorage.",
        verifySpec: {
          url: ctx.url,
          layer: "sec:hygiene",
          checkId: `client-secret:${clientAudit.secretLocations[0]}`
        }
      })
    }

    if (clientAudit.jsLinks.length > 0) {
      findings.push({
        id: makeFindingId("sec:hygiene", "javascript-href"),
        layer: "sec:hygiene",
        kind: "bug",
        severity: "medium",
        confidence: 0.98,
        impactScore: severityWeight("medium") + 5,
        title: `javascript: href link(s) found (${clientAudit.jsLinks.length})`,
        attribution: clientAudit.jsLinks[0]!,
        detail: `Found clickable javascript: URI(s): ${clientAudit.jsLinks.join(", ")}.`,
        fixHint: "Replace javascript: links with <button type='button'> and event listeners.",
        verifySpec: {
          url: ctx.url,
          layer: "sec:hygiene",
          checkId: "javascript-href"
        }
      })
    }

    const scoutState = await ctx.callTool("diag_state", {}).catch(() => null)
    if (scoutState && SECRET_VALUE_RE.test(JSON.stringify(scoutState))) {
      findings.push({
        id: makeFindingId("sec:hygiene", "unredacted-webmcp-secret"),
        layer: "sec:hygiene",
        kind: "bug",
        severity: "high",
        confidence: 0.95,
        impactScore: severityWeight("high") + 25,
        title: "Unredacted secret-shaped token in diag_state output",
        attribution: "window.__SCOUT__.diag_state",
        detail: "diag_state returned a JWT or API key value without redaction.",
        fixHint: "Ensure secret keys are scrubbed or matched by Scout's secret key pattern before returning state.",
        verifySpec: {
          url: ctx.url,
          layer: "sec:hygiene",
          checkId: "unredacted-webmcp-secret"
        }
      })
    }

    return findings
  }
}
