import type { PublicScanReport } from "./scanner"

const q = (s: unknown): string => JSON.stringify(String(s ?? "").replace(/\s+/g, " ").trim())
const cell = (s: unknown): string => String(s ?? "").replace(/[|\r\n]+/g, " ").trim()

/**
 * Compile a live Scout PublicScanReport into an Agent-Native COSM Audit Card (~30 lines, ~120 tok).
 * Renders natively in cosmic (ui://cosmic/app 60 FPS Canvas / Kumo DOM / cosmToHtml SSR).
 */
export const reportToCosm = (report: PublicScanReport, origin = "https://scout.customer0.dev"): string => {
  const m: any = (report as any).metrics || {}
  const layers: any[] = Array.isArray((report as any).layers) ? (report as any).layers : []
  const findings: any[] = Array.isArray((report as any).findings) ? (report as any).findings : []
  const grade = String(report.grade || "?")
  const score = Number(report.score ?? 0)
  const gradeTone = grade === "A+" || grade === "A" ? "good" : grade === "B" || grade === "C" ? "warn" : "bad"
  const scanned = String(report.scannedAt || "").slice(0, 16).replace("T", " ")

  const lines: string[] = [
    "col gap=12",
    `  h ${q(`${report.host || report.slug} — ${grade} (${score}/100) · scout`)}`,
    `  t ${q(`${report.title || report.url || report.slug} · scanned ${scanned} UTC in ${report.durationMs ?? 0}ms`)} tone=mut`,
    "  row",
    `    m #score "Scout Score" ${score} /100`,
    `    m #findings "Findings" ${findings.length}`,
    `    m #unused "Unused JS" ${m.unusedJsKb ?? 0} KB`,
    `    m #idle "Idle DOM" ${m.idleMutationsPerSec ?? 0} /s`,
    `    b #grade ${q(`Grade ${grade}`)} ${gradeTone}`,
  ]

  if (layers.length > 0) {
    lines.push("  tbl #layers | Layer | Status | Time | Measured Output")
    for (const l of layers) {
      lines.push(`    ${cell(l.id)} | ${cell(String(l.status || "").toUpperCase())} | ${l.durationMs ?? 0}ms | ${cell(l.output)}`)
    }
  }

  if (findings.length > 0) {
    lines.push("  tbl #issues | Severity | Layer | Finding | Fix")
    for (const f of findings.slice(0, 8)) {
      lines.push(`    ${cell(String(f.severity || "").toUpperCase())} | ${cell(f.layer)} | ${cell(f.title)} | ${cell(f.fixHint)}`)
    }
  } else {
    lines.push(`  b #clean "0 findings — all passive layers clean" good`)
  }

  lines.push(
    "  kv",
    `    Report URL: ${origin}/r/${encodeURIComponent(report.slug || "")}`,
    `    COSM Wire: ${origin}/r/${encodeURIComponent(report.slug || "")}/audit.cosm`,
    `    Requests: ${m.requests ?? 0} (${m.transferKb ?? 0} KB · ${m.failedRequests ?? 0} failed · ${m.mobileOverflowPx ?? 0}px mobile overflow)`
  )
  return lines.join("\n")
}
