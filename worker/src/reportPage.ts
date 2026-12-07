import type { PublicScanReport } from "./scanner.ts"

const esc = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")

export const renderBadgeSvg = (report: PublicScanReport | null): string => {
  const isClean = report ? report.findings.filter((f) => f.severity === "critical" || f.severity === "high").length === 0 : false
  const label = report ? `${report.grade} · ${report.findings.length === 0 ? "0 issues" : `${report.findings.length} finding${report.findings.length === 1 ? "" : "s"}`}` : "unscanned"
  const accent = !report ? "#78716c" : isClean ? "#15803d" : "#ea580c"
  const width = Math.max(132, 74 + label.length * 7)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="24" viewBox="0 0 ${width} 24" role="img" aria-label="scout: ${esc(label)}">
  <rect width="${width}" height="24" rx="6" fill="#141312"/>
  <g transform="translate(6 4) scale(0.0625)">
    <g fill="#faf7f2">
      <rect x="58" y="58" width="36" height="36" rx="10"/>
      <rect x="58" y="110" width="36" height="36" rx="10"/>
      <rect x="58" y="162" width="36" height="36" rx="10"/>
      <rect x="110" y="58" width="36" height="36" rx="10"/>
      <rect x="110" y="110" width="36" height="36" rx="10"/>
      <rect x="110" y="162" width="36" height="36" rx="10"/>
      <rect x="162" y="110" width="36" height="36" rx="10"/>
      <rect x="162" y="162" width="36" height="36" rx="10"/>
    </g>
    <rect x="162" y="58" width="36" height="36" rx="10" fill="${accent}"/>
  </g>
  <text x="27" y="16" fill="#faf7f2" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11" font-weight="600">scout</text>
  <line x1="66" y1="5" x2="66" y2="19" stroke="#2f2b27"/>
  <text x="74" y="16" fill="${accent === "#15803d" ? "#86efac" : "#fdba74"}" font-family="ui-monospace,SFMono-Regular,Menlo,monospace" font-size="11" font-weight="600">${esc(label)}</text>
</svg>`
}

export const renderReportHtml = (report: PublicScanReport, origin: string): string => {
  const reportUrl = `${origin}/r/${encodeURIComponent(report.slug)}`
  const shotUrl = `${origin}/r/${encodeURIComponent(report.slug)}/shot.jpg`
  const badgeUrl = `${origin}/badge/${encodeURIComponent(report.slug)}.svg`
  const cliCmd = `npx github:acoyfellow/scout sweep ${report.url} --inject --agent`
  const badgeMd = `[![scout](${badgeUrl})](${reportUrl})`
  const highCount = report.findings.filter((f) => f.severity === "critical" || f.severity === "high").length
  const gradeColor = highCount === 0 ? "#15803d" : "#c2410c"
  const gradeBg = highCount === 0 ? "#f0fdf4" : "#fff4eb"
  const desc = `${report.host} scored ${report.grade} (${report.score}/100) on Scout: ${report.findings.length} finding(s), ${report.metrics.unusedJsKb}KB unused JS, ${report.metrics.idleMutationsPerSec} idle DOM mut/s.`

  const layersRowsHtml = report.layers
    .map((l) => {
      const st = l.status ?? (l.findings === 0 ? "pass" : "fail")
      const badgeCls = st === "pass" ? "st-pass" : st === "warn" ? "st-warn" : "st-fail"
      const badgeText = st === "pass" ? "PASS" : st === "warn" ? "WARN" : "FAIL"
      const ms = typeof l.durationMs === "number" ? `${l.durationMs}ms` : "-"
      const out = l.output || (l.findings === 0 ? "0 findings" : `${l.findings} finding(s)`)
      return `<tr>
        <td class="l-id">${esc(l.id)}</td>
        <td><span class="st ${badgeCls}">${badgeText}</span></td>
        <td class="l-ms">${esc(ms)}</td>
        <td class="l-out">${esc(out)}</td>
      </tr>`
    })
    .join("")

  const findingsHtml =
    report.findings.length === 0
      ? `<div class="pass-card"><strong>PASS — 0 findings across all 8 passive Scout layers.</strong><p>No uncaught errors, mobile overflow, WCAG landmark/alt/label gaps, hidden agent prompt injection, or idle DOM storms detected.</p></div>`
      : report.findings
          .map(
            (f) => `<article class="finding sev-${esc(f.severity)}">
        <div class="finding-head">
          <span class="sev">${esc(f.severity.toUpperCase())}</span>
          <span class="layer">${esc(f.layer)}</span>
          <span class="fid">${esc(f.id)}</span>
        </div>
        <h3>${esc(f.title)}</h3>
        <p class="why">${esc(f.detail)}</p>
        <p class="fix"><strong>Fix:</strong> ${esc(f.fixHint)}</p>
      </article>`
          )
          .join("")

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(report.host)} (${esc(report.grade)}) — scout live report</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(reportUrl)}">
<link rel="icon" href="/brand/scout-favicon.svg" type="image/svg+xml">
<meta property="og:type" content="website">
<meta property="og:site_name" content="scout">
<meta property="og:url" content="${esc(reportUrl)}">
<meta property="og:title" content="${esc(report.host)} scored ${esc(report.grade)} on Scout (${report.findings.length} finding${report.findings.length === 1 ? "" : "s"})">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(shotUrl)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(report.host)} scored ${esc(report.grade)} on Scout">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(shotUrl)}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:opsz,wght@6..144,400..700&family=Google+Sans+Mono:wght@400;500;600&display=swap">
<style>
*{box-sizing:border-box}
body{margin:0;background:#faf7f2;color:#1a1614;font:400 14px/1.6 "Google Sans Flex",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.wrap{max-width:980px;margin:0 auto;padding:32px 20px 80px}
header{display:flex;align-items:center;justify-content:space-between;gap:16px;padding-bottom:24px;border-bottom:1px solid #e5ddd0}
.brand{display:flex;align-items:center;gap:10px;text-decoration:none;color:#1a1614;font-weight:600;font-size:18px;letter-spacing:-.03em}
nav{display:flex;gap:14px;font:500 12px "Google Sans Mono",monospace}
nav a{color:#575049;text-decoration:none}
nav a:hover{color:#1a1614}
.hero{display:grid;gap:24px;grid-template-columns:minmax(0,1fr) 360px;align-items:start;margin-top:28px}
@media(max-width:820px){.hero{grid-template-columns:1fr}}
.grade-row{display:flex;align-items:center;gap:14px;flex-wrap:wrap}
.grade{display:inline-flex;align-items:center;justify-content:center;min-width:60px;height:60px;border-radius:16px;font:700 28px "Google Sans Mono",monospace;color:${gradeColor};background:${gradeBg};border:1.5px solid ${gradeColor}}
h1{margin:0;font-size:26px;letter-spacing:-.03em;line-height:1.15;word-break:break-word}
.meta{margin:6px 0 0;font:400 12px "Google Sans Mono",monospace;color:#6e645b}
.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:18px}
@media(max-width:640px){.metrics{grid-template-columns:repeat(2,1fr)}}
.m{background:#fff;border:1px solid #e5ddd0;border-radius:12px;padding:12px 14px}
.m span{display:block;font:500 10.5px "Google Sans Mono",monospace;text-transform:uppercase;color:#6e645b}
.m b{display:block;margin-top:4px;font:600 18px "Google Sans Mono",monospace;color:#1a1614}
.shot{background:#141312;border:1px solid #e5ddd0;border-radius:14px;overflow:hidden}
.shot img{display:block;width:100%;height:auto}
.actions{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}
.btn{cursor:pointer;border:1px solid #e5ddd0;background:#fff;color:#1a1614;border-radius:10px;padding:8px 14px;font:500 12px "Google Sans Mono",monospace;text-decoration:none}
.btn.primary{background:#1a1614;color:#faf7f2;border-color:#1a1614}
.btn:hover{border-color:#c2410c}
.cli{margin-top:16px;background:#141312;color:#faf7f2;border-radius:12px;padding:12px 14px;font:400 12px/1.5 "Google Sans Mono",monospace;overflow-x:auto;display:flex;align-items:center;justify-content:space-between;gap:12px}
.cli code{white-space:nowrap}
.section-title{margin:34px 0 14px;font:600 12px "Google Sans Mono",monospace;text-transform:uppercase;letter-spacing:.08em;color:#6e645b}
.finding{background:#fff;border:1px solid #e5ddd0;border-radius:14px;padding:16px 18px;margin-bottom:12px}
.finding.sev-critical,.finding.sev-high{border-left:4px solid #ea580c}
.finding.sev-medium{border-left:4px solid #d97706}
.finding.sev-low{border-left:4px solid #a8a29e}
.finding-head{display:flex;align-items:center;gap:8px;font:600 11px "Google Sans Mono",monospace;margin-bottom:6px}
.sev{padding:2px 7px;border-radius:6px;background:#fff4eb;color:#c2410c}
.layer{padding:2px 7px;border-radius:6px;background:#f5f0e7;color:#44403c}
.fid{color:#8a7f74;margin-left:auto}
.finding h3{margin:0;font-size:15px;letter-spacing:-.01em}
.why{margin:6px 0 0;color:#575049;font-size:13.5px}
.fix{margin:8px 0 0;font-size:13px;color:#2f2a26;background:#faf7f2;padding:8px 10px;border-radius:8px}
.pass-card{background:#f0fdf4;border:1px solid #bbf7d0;color:#14532d;border-radius:14px;padding:18px 20px}
.pass-card p{margin:6px 0 0;font-size:13.5px}
.layer-card{background:#fff;border:1px solid #e5ddd0;border-radius:14px;overflow:hidden}
.layer-tbl{width:100%;border-collapse:collapse;font-size:12.5px}
.layer-tbl th{background:#faf7f2;text-align:left;padding:10px 14px;font:600 10.5px "Google Sans Mono",monospace;text-transform:uppercase;letter-spacing:.06em;color:#6e645b;border-bottom:1px solid #e5ddd0}
.layer-tbl td{padding:10px 14px;border-bottom:1px solid #f2ece2;vertical-align:top}
.layer-tbl tr:last-child td{border-bottom:0}
.l-id{font:600 12px "Google Sans Mono",monospace;white-space:nowrap;color:#1a1614}
.l-ms{font:400 12px "Google Sans Mono",monospace;white-space:nowrap;color:#6e645b}
.l-out{font:400 12px "Google Sans Mono",monospace;color:#2f2a26}
.st{display:inline-block;padding:2px 7px;border-radius:6px;font:600 10.5px "Google Sans Mono",monospace}
.st-pass{background:#f0fdf4;color:#15803d}
.st-warn{background:#fffbeb;color:#b45309}
.st-fail{background:#fff4eb;color:#c2410c}
.scan-form{display:flex;gap:8px;margin-top:28px;background:#fff;border:1px solid #e5ddd0;border-radius:14px;padding:10px}
.scan-form input{flex:1;border:0;outline:0;font:400 13.5px "Google Sans Mono",monospace;padding:6px 10px;background:transparent;color:#1a1614}
.badge-box{margin-top:16px;display:flex;align-items:center;gap:12px;flex-wrap:wrap;font:400 12px "Google Sans Mono",monospace;color:#575049}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <a class="brand" href="/">
      <img src="/brand/scout-mark-animated.svg" width="28" height="28" alt="scout">
      <span>scout</span>
    </a>
    <nav>
      <a href="/">Live Demo</a>
      <a href="/docs">Docs (19 layers)</a>
      <a href="/brand/">Brand</a>
      <a href="https://github.com/acoyfellow/scout">GitHub</a>
    </nav>
  </header>

  <main>
    <div class="hero">
      <div>
        <div class="grade-row">
          <div class="grade">${esc(report.grade)}</div>
          <div>
            <h1>${esc(report.host)}</h1>
            <div class="meta">${esc(report.url)} · ${report.score}/100 · scanned ${esc(report.scannedAt.slice(0, 16).replace("T", " "))} UTC (${report.durationMs}ms)</div>
          </div>
        </div>
        <div class="metrics">
          <div class="m"><span>Findings</span><b>${report.findings.length}</b></div>
          <div class="m"><span>Unused JS</span><b>${report.metrics.unusedJsKb}KB</b></div>
          <div class="m"><span>Idle DOM</span><b>${report.metrics.idleMutationsPerSec}/s</b></div>
          <div class="m"><span>Requests</span><b>${report.metrics.requests}</b></div>
        </div>
        <div class="cli">
          <code id="cli-cmd">${esc(cliCmd)}</code>
          <button class="btn" type="button" onclick="navigator.clipboard?.writeText(document.getElementById('cli-cmd').textContent);this.textContent='Copied'">Copy CLI</button>
        </div>
        <div class="badge-box">
          <img src="${esc(badgeUrl)}" alt="scout badge">
          <button class="btn" type="button" onclick="navigator.clipboard?.writeText(${esc(JSON.stringify(badgeMd))});this.textContent='Badge Copied'">Copy README Badge</button>
          <button class="btn" type="button" id="refresh-btn">Re-scan</button>
        </div>
      </div>
      <div class="shot">
        <img src="${esc(shotUrl)}" alt="Screenshot of ${esc(report.host)}" width="1280" height="800">
      </div>
    </div>

    <div class="section-title">Layer-by-Layer Output (${report.layers.length} Passive Layers)</div>
    <div class="layer-card">
      <table class="layer-tbl">
        <thead>
          <tr><th>Layer</th><th>Status</th><th>Time</th><th>Measured Output</th></tr>
        </thead>
        <tbody>
          ${layersRowsHtml}
        </tbody>
      </table>
    </div>

    <div class="section-title">Findings (${report.findings.length})</div>
    ${findingsHtml}

    <form class="scan-form" id="scan-form">
      <input id="scan-url" type="text" placeholder="Scan another URL (e.g. https://linear.app)" aria-label="Website URL to scan" required>
      <button class="btn primary" type="submit" id="scan-submit">Scan URL -></button>
    </form>
  </main>
</div>
<script>
const runScan = async (url, refresh) => {
  const btn = document.getElementById(refresh ? "refresh-btn" : "scan-submit");
  const prev = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Scanning...";
  try {
    const res = await fetch("/api/scan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url, refresh: Boolean(refresh) })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Scan failed");
    location.href = data.reportUrl;
  } catch (err) {
    alert(err.message || "Scan failed");
    btn.disabled = false;
    btn.textContent = prev;
  }
};
document.getElementById("scan-form").addEventListener("submit", (e) => {
  e.preventDefault();
  runScan(document.getElementById("scan-url").value, false);
});
document.getElementById("refresh-btn").addEventListener("click", () => {
  runScan(${JSON.stringify(report.url)}, true);
});
</script>
</body>
</html>`
}
