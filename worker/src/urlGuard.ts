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

const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/
const BLOCKED_TLDS = [".local", ".localhost", ".internal", ".lan", ".home", ".arpa", ".corp", ".test", ".invalid"]

const fnv1aHex = (input: string): string => {
  let h = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return (h >>> 0).toString(16).padStart(8, "0")
}

export const urlToSlug = (normalizedUrl: string): string => {
  const u = new URL(normalizedUrl)
  const host = u.hostname.toLowerCase().replace(/^www\./, "")
  const cleanPath = u.pathname.replace(/^\/+|\/+$/g, "")
  if (!cleanPath && !u.search) return host
  const pathPart = cleanPath
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36)
  const suffix = u.search || cleanPath.length > 36 ? `-${fnv1aHex(u.pathname + u.search).slice(0, 6)}` : ""
  return pathPart ? `${host}--${pathPart}${suffix}` : `${host}--${fnv1aHex(u.search).slice(0, 6)}`
}

export const parsePublicScanUrl = (raw: string): ParsedScanTarget | RejectedScanTarget => {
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
  if (host === "scout.customer0.dev" && (u.pathname.startsWith("/r/") || u.pathname.startsWith("/api/"))) {
    return { ok: false, reason: "Cannot recursively scan a Scout report or API endpoint." }
  }
  u.hash = ""
  const normalized = u.toString()
  return {
    ok: true,
    url: normalized,
    host,
    slug: urlToSlug(normalized)
  }
}
