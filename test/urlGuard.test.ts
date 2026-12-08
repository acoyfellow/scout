import { describe, expect, it } from "vitest"
import { handleFetch } from "../worker/src/router.ts"
import {
  isPrivateOrReservedIp,
  isValidSlug,
  normalizeIpRateKey,
  parsePublicScanUrl,
  resolveAndValidateHost
} from "../worker/src/urlGuard.ts"

describe("public URL scanner SSRF guard", () => {
  it("normalizes valid public domains, strips cache-busting query strings, and builds deterministic slugs", () => {
    const a = parsePublicScanUrl("linear.app")
    expect(a.ok).toBe(true)
    if (a.ok) {
      expect(a.url).toBe("https://linear.app/")
      expect(a.slug).toBe("linear.app")
    }
    const q1 = parsePublicScanUrl("https://linear.app/?x=1")
    const q2 = parsePublicScanUrl("https://linear.app/?x=2&utm=foo")
    expect(q1.ok && q2.ok).toBe(true)
    if (q1.ok && q2.ok) {
      expect(q1.slug).toBe("linear.app")
      expect(q2.slug).toBe("linear.app")
      expect(q1.url).toBe("https://linear.app/")
    }
    const b = parsePublicScanUrl("https://www.stripe.com/pricing#top")
    expect(b.ok).toBe(true)
    if (b.ok) {
      expect(b.slug).toBe("stripe.com--pricing")
    }
  })

  it("blocks localhost, private IPs, internal suffixes, credentials, and recursive report/badge URLs", () => {
    const blocked = [
      "http://localhost:3000",
      "http://127.0.0.1/admin",
      "http://169.254.169.254/latest/meta-data/",
      "https://service.internal/api",
      "https://user:pass@example.com",
      "https://example.com:8443",
      "https://scout.customer0.dev/r/linear.app",
      "https://scout.customer0.dev/badge/linear.app.svg",
      "https://scout.customer0.dev/api/scan",
      "file:///etc/passwd"
    ]
    for (const u of blocked) {
      expect(parsePublicScanUrl(u).ok).toBe(false)
    }
  })

  it("identifies private, loopback, CGNAT, link-local, and IPv4-mapped IPv6 addresses", () => {
    for (const priv of [
      "127.0.0.1",
      "10.0.0.1",
      "100.64.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "192.168.1.1",
      "224.0.0.1",
      "::1",
      "::",
      "fc00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "::ffff:a9fe:a9fe",
      "64:ff9b::1"
    ]) {
      expect(isPrivateOrReservedIp(priv)).toBe(true)
    }
    for (const pub of ["1.1.1.1", "8.8.8.8", "104.18.32.7", "2606:4700:4700::1111"]) {
      expect(isPrivateOrReservedIp(pub)).toBe(false)
    }
  })

  it("blocks DNS rebinding via resolveAndValidateHost when DoH returns private IPs", async () => {
    const fakePrivateFetch = (async () =>
      new Response(JSON.stringify({ Answer: [{ type: 1, data: "169.254.169.254" }] }), { status: 200 })) as typeof fetch
    const blocked = await resolveAndValidateHost("rebind.attacker.example", fakePrivateFetch)
    expect(blocked.ok).toBe(false)

    const fakePublicFetch = (async () =>
      new Response(JSON.stringify({ Answer: [{ type: 1, data: "104.18.32.7" }] }), { status: 200 })) as typeof fetch
    const allowed = await resolveAndValidateHost("linear.app", fakePublicFetch)
    expect(allowed.ok).toBe(true)
  })

  it("validates slugs strictly and normalizes IPv6 rate-limit keys to /64", () => {
    expect(isValidSlug("linear.app")).toBe(true)
    expect(isValidSlug("stripe.com--pricing-12ab34")).toBe(true)
    expect(isValidSlug("../secrets")).toBe(false)
    expect(isValidSlug("a/b")).toBe(false)
    expect(isValidSlug("foo%20bar")).toBe(false)
    expect(normalizeIpRateKey("2606:4700:4700:1111:aaaa:bbbb:cccc:dddd")).toBe("2606:4700:4700:1111::/64")
    expect(normalizeIpRateKey("2606:4700:4700:1111:1:2:3:4")).toBe("2606:4700:4700:1111::/64")
  })

  it("enforces fail-closed IP check, distributed rate limiter, and safe slug decoding in worker", async () => {
    const env = {
      ASSETS: { fetch: async () => new Response("ok") },
      BROWSER: {},
      SCAN_RATE_LIMITER: { limit: async () => ({ success: false }) }
    }

    const noIpRes = await handleFetch(
      new Request("https://scout.customer0.dev/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: "https://example.com" })
      }),
      env
    )
    expect(noIpRes.status).toBe(400)

    const limitedRes = await handleFetch(
      new Request("https://scout.customer0.dev/api/scan", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.10" },
        body: JSON.stringify({ url: "https://example.com" })
      }),
      env
    )
    expect(limitedRes.status).toBe(429)

    const badEscape = await handleFetch(new Request("https://scout.customer0.dev/api/report/%E0%A4%A"), env)
    expect(badEscape.status).toBe(400)

    const traversal = await handleFetch(new Request("https://scout.customer0.dev/api/report/..%2Fsecret"), env)
    expect(traversal.status).toBe(400)
  })
})
