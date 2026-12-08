export interface ParsedScanTarget {
  readonly ok: true
  readonly url: string
  readonly host: string
  readonly slug: string
}

export interface RejectedScanTarget {
  readonly ok: false
  readonly reason: string
}

export interface ParseScanOptions {
  readonly allowQuery?: boolean
}

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
const SLUG_RE = /^[a-z0-9.-]{1,120}$/
const BLOCKED_TLDS = [".local", ".localhost", ".internal", ".lan", ".home", ".arpa", ".corp", ".test", ".invalid"]

export const fnv1aHex = (input: string): string => {
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, "0")
}

export const isValidSlug = (slug: string): boolean =>
  SLUG_RE.test(slug) && !slug.includes("..") && !slug.startsWith(".") && !slug.endsWith(".")

const isPrivateIpv4Octets = (a: number, b: number, c: number): boolean => {
  if (a === 0) return true
  if (a === 10) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 0 && c === 0) return true
  if (a === 192 && b === 0 && c === 2) return true
  if (a === 192 && b === 168) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a === 198 && b === 51 && c === 100) return true
  if (a === 203 && b === 0 && c === 113) return true
  if (a >= 224) return true
  return false
}

export const isPrivateOrReservedIp = (rawIp: string): boolean => {
  const ip = rawIp.trim().toLowerCase().replace(/^\[|\]$/g, "").split("%")[0] ?? ""
  if (!ip) return true
  const v4 = IPV4_RE.exec(ip)
  if (v4) {
    const a = Number(v4[1])
    const b = Number(v4[2])
    const c = Number(v4[3])
    const d = Number(v4[4])
    if (a > 255 || b > 255 || c > 255 || d > 255) return true
    return isPrivateIpv4Octets(a, b, c)
  }
  if (!ip.includes(":")) return true
  if (ip === "::" || ip === "::1" || ip === "0:0:0:0:0:0:0:1" || ip === "0:0:0:0:0:0:0:0") return true
  const mappedDotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(ip)
  if (mappedDotted && mappedDotted[1]) return isPrivateOrReservedIp(mappedDotted[1])
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(ip)
  if (mappedHex && mappedHex[1] && mappedHex[2]) {
    const hi = parseInt(mappedHex[1], 16)
    const lo = parseInt(mappedHex[2], 16)
    return isPrivateIpv4Octets((hi >> 8) & 255, hi & 255, (lo >> 8) & 255)
  }
  const firstGroup = parseInt(ip.split(":")[0] || "0", 16)
  if (Number.isNaN(firstGroup)) return true
  if ((firstGroup & 0xfe00) === 0xfc00) return true
  if ((firstGroup & 0xffc0) === 0xfe80) return true
  if ((firstGroup & 0xffc0) === 0xfec0) return true
  if ((firstGroup & 0xff00) === 0xff00) return true
  if (ip.startsWith("64:ff9b::")) return true
  if (ip.startsWith("2001:db8:")) return true
  return false
}

export const normalizeIpRateKey = (rawIp: string): string => {
  const ip = rawIp.trim().toLowerCase()
  if (!ip.includes(":")) return ip
  const expanded = ip.split(":")
  return expanded.slice(0, 4).join(":") + "::/64"
}

export const urlToSlug = (normalizedUrl: string): string => {
  const u = new URL(normalizedUrl)
  const schemePrefix = u.protocol === "http:" ? "http--" : ""
  const host = u.hostname.toLowerCase().replace(/^www\./, "")
  const cleanPath = u.pathname.replace(/^\/+|\/+$/g, "")
  if (!cleanPath) return `${schemePrefix}${host}`
  const pathPart = cleanPath
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36)
  const suffix = cleanPath.length > 36 || cleanPath !== pathPart ? `-${fnv1aHex(u.pathname).slice(0, 6)}` : ""
  return pathPart
    ? `${schemePrefix}${host}--${pathPart}${suffix}`
    : `${schemePrefix}${host}--${fnv1aHex(u.pathname).slice(0, 6)}`
}

export const parsePublicScanUrl = (
  raw: string,
  options: ParseScanOptions = {}
): ParsedScanTarget | RejectedScanTarget => {
  const trimmed = (raw ?? "").trim()
  if (!trimmed || trimmed.length > 512) {
    return { ok: false, reason: "Enter a public website URL (e.g. https://example.com)." }
  }
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  let u: URL
  try {
    u = new URL(withProto)
  } catch {
    return { ok: false, reason: "Invalid URL format." }
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") {
    return { ok: false, reason: "Only http(s) URLs are supported." }
  }
  if (u.username || u.password) {
    return { ok: false, reason: "URLs with embedded credentials are not allowed." }
  }
  if (u.port && u.port !== "80" && u.port !== "443") {
    return { ok: false, reason: "Only standard ports (80/443) are allowed." }
  }
  const host = u.hostname.toLowerCase()
  if (!host || !host.includes(".") || host === "localhost" || host.startsWith("[") || host.includes(":")) {
    return { ok: false, reason: "Private hosts, localhost, and raw IP addresses are blocked." }
  }
  if (IPV4_RE.test(host)) {
    return { ok: false, reason: "Raw IP addresses are blocked." }
  }
  if (BLOCKED_TLDS.some((sfx) => host.endsWith(sfx))) {
    return { ok: false, reason: "Internal or private domain suffixes are blocked." }
  }
  if (
    host === "scout.customer0.dev" &&
    (u.pathname.startsWith("/r/") || u.pathname.startsWith("/api/") || u.pathname.startsWith("/badge/"))
  ) {
    return { ok: false, reason: "Cannot recursively scan a Scout report, badge, or API endpoint." }
  }
  u.hash = ""
  if (!options.allowQuery) {
    u.search = ""
  }
  const normalized = u.toString()
  return {
    ok: true,
    url: normalized,
    host,
    slug: urlToSlug(normalized)
  }
}

export const resolveAndValidateHost = async (
  host: string,
  fetchImpl: typeof fetch = fetch
): Promise<{ readonly ok: true; readonly ips: readonly string[] } | RejectedScanTarget> => {
  const ips: string[] = []
  for (const type of ["A", "AAAA"] as const) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 3000)
    try {
      const res = await fetchImpl(
        `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=${type}`,
        { headers: { accept: "application/dns-json" }, signal: controller.signal }
      )
      if (!res.ok) continue
      const data = (await res.json()) as { Answer?: { type?: number; data?: string }[] }
      for (const ans of data.Answer ?? []) {
        if ((ans.type === 1 || ans.type === 28) && typeof ans.data === "string") {
          if (isPrivateOrReservedIp(ans.data)) {
            return { ok: false, reason: "Target host resolves to a private or reserved IP address." }
          }
          ips.push(ans.data)
        }
      }
    } catch {
      return { ok: false, reason: "Could not resolve target hostname safely." }
    } finally {
      clearTimeout(timer)
    }
  }
  if (ips.length === 0) {
    return { ok: false, reason: "Target hostname did not resolve to a public IP address." }
  }
  return { ok: true, ips }
}
