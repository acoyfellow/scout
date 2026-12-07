import { describe, expect, it } from "vitest"
import { parsePublicScanUrl } from "../worker/src/urlGuard.ts"

describe("public URL scanner SSRF guard", () => {
  it("normalizes valid public domains and builds deterministic slugs", () => {
    const a = parsePublicScanUrl("linear.app")
    expect(a.ok).toBe(true)
    if (a.ok) {
      expect(a.url).toBe("https://linear.app/")
      expect(a.slug).toBe("linear.app")
    }
    const b = parsePublicScanUrl("https://www.stripe.com/pricing#top")
    expect(b.ok).toBe(true)
    if (b.ok) {
      expect(b.slug).toBe("stripe.com--pricing")
    }
  })

  it("blocks localhost, private IPs, internal suffixes, credentials, and recursive report URLs", () => {
    const blocked = [
      "http://localhost:3000",
      "http://127.0.0.1/admin",
      "http://169.254.169.254/latest/meta-data/",
      "https://service.internal/api",
      "https://user:pass@example.com",
      "https://example.com:8443",
      "https://scout.customer0.dev/r/linear.app",
      "file:///etc/passwd"
    ]
    for (const u of blocked) {
      expect(parsePublicScanUrl(u).ok).toBe(false)
    }
  })
})
