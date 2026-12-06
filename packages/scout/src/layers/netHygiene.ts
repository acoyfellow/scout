import { makeFindingId, severityWeight, shortUrl, type ScoutFinding, type ScoutLayer } from "./types.ts"

const HASHED_ASSET_RE = /[.-][a-f0-9]{7,}\.(js|mjs|css|wasm|woff2)(\?|$)/i
const COMPRESSIBLE_TYPE_RE = /(javascript|json|text\/|svg|xml|wasm)/i

export const netHygieneLayer: ScoutLayer = {
  id: "net:hygiene",
  kind: "perf",
  needs: ["network"],
  run: async (ctx) => {
    const findings: ScoutFinding[] = []
    const getCounts = new Map<string, { count: number; bytes: number; urls: string[] }>()
    const uncompressed: Array<{ url: string; kb: number }> = []
    const uncachedHashed: Array<{ url: string; cc: string }> = []
    const redirects: Array<{ from: string; to: string }> = []

    for (const r of ctx.networkLog) {
      if (r.url.startsWith("data:") || r.url.startsWith("blob:")) continue
      let isLocal = false
      try {
        const host = new URL(r.url).hostname
        isLocal = host === "127.0.0.1" || host === "localhost"
      } catch {}

      if (r.method === "GET" && r.status >= 200 && r.status < 400) {
        const prev = getCounts.get(r.url) ?? { count: 0, bytes: 0, urls: [] }
        prev.count += 1
        prev.bytes += r.transferBytes
        getCounts.set(r.url, prev)
      }

      if (
        !isLocal &&
        r.status === 200 &&
        COMPRESSIBLE_TYPE_RE.test(r.contentType) &&
        r.decodedBytes >= 18 * 1024 &&
        !/(br|gzip|zstd|deflate)/i.test(r.contentEncoding)
      ) {
        uncompressed.push({ url: r.url, kb: Number((r.decodedBytes / 1024).toFixed(1)) })
      }

      if (
        !isLocal &&
        r.status === 200 &&
        HASHED_ASSET_RE.test(r.url) &&
        (!r.cacheControl || /no-store|no-cache|max-age=0/i.test(r.cacheControl))
      ) {
        uncachedHashed.push({ url: r.url, cc: r.cacheControl || "(missing)" })
      }

      if (r.redirectedFrom && r.resourceType !== "document") {
        redirects.push({ from: r.redirectedFrom, to: r.url })
      }
    }

    for (const [reqUrl, info] of getCounts.entries()) {
      if (info.count >= 3 && !/\/api\/catalog/i.test(reqUrl)) {
        const severity = info.count >= 5 ? "high" : "medium"
        findings.push({
          id: makeFindingId("net:hygiene", `polling-storm:${shortUrl(reqUrl)}`),
          layer: "net:hygiene",
          kind: "perf",
          severity,
          confidence: 0.9,
          impactScore: Math.round(severityWeight(severity) + Math.min(30, info.count * 4)),
          title: `Repeated GET burst: ${info.count}x ${shortUrl(reqUrl)}`,
          attribution: reqUrl,
          detail: `Fetched ${shortUrl(reqUrl)} ${info.count} times during a single page load/sweep (${Number((info.bytes / 1024).toFixed(1))}KB total).`,
          metric: { name: "duplicate_get_count", value: info.count, unit: "reqs", threshold: 3 },
          fixHint: "Deduplicate in-flight fetches or share a single cached promise/store across subscribers.",
          verifySpec: {
            url: ctx.url,
            layer: "net:hygiene",
            checkId: `polling-storm:${shortUrl(reqUrl)}`,
            baselineValue: info.count
          }
        })
      }
    }

    if (uncompressed.length > 0) {
      uncompressed.sort((a, b) => b.kb - a.kb)
      const top = uncompressed[0]!
      const totalKb = Number(uncompressed.reduce((s, x) => s + x.kb, 0).toFixed(1))
      findings.push({
        id: makeFindingId("net:hygiene", `uncompressed:${shortUrl(top.url)}`),
        layer: "net:hygiene",
        kind: "perf",
        severity: totalKb >= 100 ? "high" : "medium",
        confidence: 0.96,
        impactScore: Math.round(severityWeight(totalKb >= 100 ? "high" : "medium") + Math.min(40, totalKb / 5)),
        title: `Uncompressed responses: ${uncompressed.length} asset(s), ${totalKb}KB raw`,
        attribution: top.url,
        detail: `${shortUrl(top.url)} (${top.kb}KB) served without br/gzip Content-Encoding.`,
        metric: { name: "uncompressed_kb", value: totalKb, unit: "KB", threshold: 18 },
        fixHint: "Enable Brotli/gzip compression at the Worker/CDN edge for text, JS, CSS, JSON, and WASM.",
        verifySpec: {
          url: ctx.url,
          layer: "net:hygiene",
          checkId: `uncompressed:${shortUrl(top.url)}`,
          baselineValue: totalKb
        }
      })
    }

    if (uncachedHashed.length > 0) {
      const top = uncachedHashed[0]!
      findings.push({
        id: makeFindingId("net:hygiene", `uncached-hashed:${shortUrl(top.url)}`),
        layer: "net:hygiene",
        kind: "perf",
        severity: "medium",
        confidence: 0.92,
        impactScore: severityWeight("medium") + Math.min(20, uncachedHashed.length * 4),
        title: `Content-hashed asset(s) not cached: ${uncachedHashed.length} file(s)`,
        attribution: top.url,
        detail: `${shortUrl(top.url)} has Cache-Control: ${top.cc} despite a content hash in its filename.`,
        metric: { name: "uncached_hashed_count", value: uncachedHashed.length, unit: "files", threshold: 0 },
        fixHint: "Serve hashed static assets with Cache-Control: public, max-age=31536000, immutable.",
        verifySpec: {
          url: ctx.url,
          layer: "net:hygiene",
          checkId: `uncached-hashed:${shortUrl(top.url)}`,
          baselineValue: uncachedHashed.length
        }
      })
    }

    if (redirects.length >= 1) {
      const top = redirects[0]!
      findings.push({
        id: makeFindingId("net:hygiene", `subresource-redirect:${shortUrl(top.from)}`),
        layer: "net:hygiene",
        kind: "perf",
        severity: "low",
        confidence: 0.9,
        impactScore: severityWeight("low") + redirects.length * 3,
        title: `Subresource redirect hop(s): ${redirects.length} asset(s)`,
        attribution: top.from,
        detail: `${shortUrl(top.from)} redirected to ${shortUrl(top.to)}, adding a full round-trip.`,
        metric: { name: "subresource_redirects", value: redirects.length, unit: "hops", threshold: 0 },
        fixHint: "Reference the final canonical asset URL directly.",
        verifySpec: {
          url: ctx.url,
          layer: "net:hygiene",
          checkId: `subresource-redirect:${shortUrl(top.from)}`,
          baselineValue: redirects.length
        }
      })
    }

    return findings
  }
}
