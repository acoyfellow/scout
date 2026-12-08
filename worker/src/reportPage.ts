import type { PublicScanReport } from "./scanner"

const esc = (s: string): string =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")

export const shellQuote = (s: string): string => `'${s.replace(/'/g, `'\\''`)}'`

const formatAge = (iso: string): string => {
  const diffSec = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000))
  if (diffSec < 60) return `${diffSec}s ago`
  const min = Math.round(diffSec / 60)
  if (min < 60) return `${min}m ago`
  const hr = Math.round(min / 60)
  return `${hr}h ago`
}

export const renderBadgeSvg = (report: PublicScanReport | null): string => {
  const isIncomplete = report?.grade === "INCOMPLETE"
  const rightText = !report
    ? "unscanned"
    : isIncomplete
      ? "incomplete"
      : `${report.grade} · ${report.findings.length === 0 ? "0 issues" : `${report.findings.length} ${report.findings.length === 1 ? "finding" : "findings"}`}`
  const rightColor = !report || isIncomplete
    ? "#2b2b2b"
    : report.grade === "A+" || report.grade === "A"
      ? "#fbfef9"
      : report.grade === "B" || report.grade === "C"
        ? "#b45309"
        : "#c2410c"
  const rightInk = !report || isIncomplete
    ? "#fbfef9"
    : report.grade === "A+" || report.grade === "A"
      ? "#141414"
      : "#fbfef9"
  const rightW = Math.max(92, rightText.length * 7.2 + 22)
  const leftW = 72
  const totalW = Math.round(leftW + rightW)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="24" viewBox="0 0 ${totalW} 24" role="img" aria-label="scout ${esc(rightText)}">
  <rect width="${totalW}" height="24" rx="12" fill="#141414"/>
  <rect x="${leftW}" width="${Math.round(rightW)}" height="24" rx="12" fill="${rightColor}"/>
  <rect x="${leftW}" width="12" height="24" fill="${rightColor}"/>
  <g transform="translate(8,5)">
    <rect x="0" y="0" width="3.5" height="3.5" rx="0.8" fill="#fbfef9"/>
    <rect x="0" y="5" width="3.5" height="3.5" rx="0.8" fill="#fbfef9"/>
    <rect x="0" y="10" width="3.5" height="3.5" rx="0.8" fill="#fbfef9"/>
    <rect x="5" y="0" width="3.5" height="3.5" rx="0.8" fill="#fbfef9"/>
    <rect x="5" y="5" width="3.5" height="3.5" rx="0.8" fill="#fbfef9"/>
    <rect x="5" y="10" width="3.5" height="3.5" rx="0.8" fill="#fbfef9"/>
    <rect x="10" y="5" width="3.5" height="3.5" rx="0.8" fill="#fbfef9"/>
    <rect x="10" y="10" width="3.5" height="3.5" rx="0.8" fill="#fbfef9"/>
    <rect x="10" y="0" width="3.5" height="3.5" rx="0.8" fill="#e85d24"/>
  </g>
  <text x="28" y="15.5" fill="#fbfef9" font-family="'DM Sans',-apple-system,sans-serif" font-size="11.5" font-weight="500">scout</text>
  <text x="${Math.round(leftW + rightW / 2)}" y="15.5" text-anchor="middle" fill="${rightInk}" font-family="'DM Sans',-apple-system,sans-serif" font-size="11.5" font-weight="500">${esc(rightText)}</text>
</svg>`
}

export const renderReportHtml = (report: PublicScanReport, origin: string): string => {
  const reportUrl = `${origin}/r/${encodeURIComponent(report.slug)}`
  const shotUrl = `${origin}/r/${encodeURIComponent(report.slug)}/shot.jpg`
  const badgeUrl = `${origin}/badge/${encodeURIComponent(report.slug)}.svg`
  const cliCmd = `npx github:acoyfellow/scout sweep ${shellQuote(report.url)} --inject --agent`
  const mdBadge = `[![scout](${badgeUrl})](${reportUrl})`
  const hasFaults = report.findings.length > 0 || report.grade === "INCOMPLETE"
  const scannedAge = formatAge(report.scannedAt)

  const layersRowsHtml = report.layers
    .map((l) => {
      const st = l.status ?? (l.findings === 0 ? "pass" : "fail")
      const badgeCls =
        st === "pass" ? "st-pass" : st === "warn" ? "st-warn" : st === "error" ? "st-err" : "st-fail"
      const badgeText = st === "pass" ? "PASS" : st === "warn" ? "WARN" : st === "error" ? "ERROR" : "FAIL"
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

  const m = report.metrics
  const findingsHtml =
    report.grade === "INCOMPLETE"
      ? `<div class="pass-card">
          <strong>Scan incomplete — one or more probes failed to collect data.</strong>
          <p>Check the layer table above for probe errors and retry when the target is reachable.</p>
        </div>`
      : report.findings.length === 0
        ? `<div class="pass-card">
            <strong>0 findings across all ${report.layers.length} passive layers.</strong>
            <p>Measured on cold load: ${m.consoleErrors} console error(s) · ${m.failedRequests} failed request(s) · ${m.idleMutationsPerSec}/s idle DOM churn · ${m.mobileOverflowPx}px mobile overflow · ${m.unusedJsKb}KB (${m.unusedJsPct}%) unused JS.</p>
          </div>`
        : report.findings
            .map(
              (f) => `<article class="finding">
                <div class="finding-head">
                  <span class="pill-sev pill-${esc(f.severity)}">${esc(f.severity)}</span>
                  <span class="layer-tag">${esc(f.layer)}</span>
                  <span class="attr">${esc(f.attribution)}</span>
                </div>
                <h2>${esc(f.title)}</h2>
                <p class="detail">${esc(f.detail)}</p>
                <p class="fix">Fix — ${esc(f.fixHint)}</p>
              </article>`
            )
            .join("\n")

  const displayTarget = (() => {
    try {
      const u = new URL(report.url)
      const p = u.pathname.replace(/\/+$/, "")
      return p ? `${report.host}${p}` : report.host
    } catch {
      return report.host
    }
  })()
  const pageTitleLine =
    report.title && report.title.trim() && report.title.trim().toLowerCase() !== report.host.toLowerCase()
      ? report.title.trim()
      : ""
  const ogDesc = `${displayTarget} scored ${report.grade} (${report.score}/100) on Scout: ${report.findings.length} finding(s), ${report.metrics.unusedJsKb}KB unused JS, ${report.metrics.idleMutationsPerSec}/s idle DOM mutations.`

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="robots" content="noindex, nofollow" />
  <title>${esc(displayTarget)} — ${esc(report.grade)} (${report.score}/100) · scout</title>
  <meta name="description" content="${esc(ogDesc)}" />
  <link rel="canonical" href="${esc(reportUrl)}" />
  <link rel="icon" href="/brand/scout-favicon.svg" type="image/svg+xml" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${esc(displayTarget)} scored ${esc(report.grade)} (${report.score}/100) on Scout" />
  <meta property="og:description" content="${esc(ogDesc)}" />
  <meta property="og:url" content="${esc(reportUrl)}" />
  <meta property="og:image" content="${esc(shotUrl)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(displayTarget)} — ${esc(report.grade)} (${report.score}/100) · scout" />
  <meta name="twitter:description" content="${esc(ogDesc)}" />
  <meta name="twitter:image" content="${esc(shotUrl)}" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;1,9..40,400&display=swap" rel="stylesheet" />
  <style>
    :root{color-scheme:dark;--bg:#141414;--surface:#1e1e1e;--surface-code:#0a0a0a;--ink:#fbfef9;--ink-muted:#a3a3a3;--ink-code:#fbfef9;--glass:rgba(116,116,116,.30);--nav-bg:rgba(20,20,20,.84);--line:rgba(251,254,249,.14);--btn-bg:#fbfef9;--btn-ink:#141414;--outlier:#c2410c;--outlier-text:#ff7a45;--outlier-ink:#fbfef9}
    @media(prefers-color-scheme:light){:root:not([data-theme="dark"]){color-scheme:light;--bg:#fbfef9;--surface:#f2f4ef;--surface-code:#141414;--ink:#141414;--ink-muted:#525252;--ink-code:#fbfef9;--glass:rgba(20,20,20,.08);--nav-bg:rgba(251,254,249,.86);--line:rgba(20,20,20,.14);--btn-bg:#141414;--btn-ink:#fbfef9;--outlier:#c2410c;--outlier-text:#c2410c;--outlier-ink:#fbfef9}}
    :root[data-theme="light"]{color-scheme:light;--bg:#fbfef9;--surface:#f2f4ef;--surface-code:#141414;--ink:#141414;--ink-muted:#525252;--ink-code:#fbfef9;--glass:rgba(20,20,20,.08);--nav-bg:rgba(251,254,249,.86);--line:rgba(20,20,20,.14);--btn-bg:#141414;--btn-ink:#fbfef9;--outlier:#c2410c;--outlier-text:#c2410c;--outlier-ink:#fbfef9}
    *{box-sizing:border-box;margin:0;padding:0}
    body{font-family:'DM Sans',-apple-system,BlinkMacSystemFont,sans-serif;font-weight:400;font-variant-numeric:tabular-nums;background:var(--bg);color:var(--ink);-webkit-font-smoothing:antialiased}
    a{color:inherit;text-decoration:none}
    .nav-wrap{position:sticky;top:20px;z-index:30;padding:0 24px}
    .nav-pill{max-width:992px;width:100%;margin:0 auto;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;background:var(--nav-bg);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);border:1px solid var(--line);border-radius:9999px;padding:10px 18px 10px 14px}
    .brand{display:inline-flex;align-items:center;gap:10px;font-size:15px;font-weight:500;letter-spacing:-.02em}
    .nav-links{display:flex;align-items:center;gap:14px;font-size:14px;color:var(--ink-muted)}
    .nav-links a{display:inline-flex;align-items:center;min-height:28px;padding:2px 4px}
    .nav-links a:hover{color:var(--ink)}
    .wrap{max-width:1040px;margin:0 auto;padding:56px 24px 96px}
    .hero{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:24px;align-items:start}
    @media(max-width:860px){.hero{grid-template-columns:minmax(0,1fr)}}
    .card{background:var(--surface);border:1px solid var(--line);border-radius:24px;padding:28px;min-width:0;overflow:hidden}
    .grade-row{display:flex;align-items:center;gap:20px;min-width:0}
    .grade-meta{min-width:0;flex:1}
    .grade{width:84px;height:84px;border-radius:22px;display:flex;align-items:center;justify-content:center;font-size:38px;font-weight:500;letter-spacing:-.03em;flex-shrink:0;background:${hasFaults ? "var(--outlier)" : "var(--btn-bg)"};color:${hasFaults ? "var(--outlier-ink)" : "var(--btn-ink)"}}
    .host{font-size:clamp(22px,2.8vw,30px);font-weight:400;letter-spacing:-.025em;line-height:1.15;word-break:break-word}
    .host a:hover{text-decoration:underline;text-underline-offset:4px}
    .page-title{font-size:14px;color:var(--ink);margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .sub{font-size:13px;color:var(--ink-muted);margin-top:6px}
    .metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-top:24px}
    @media(max-width:600px){.metrics{grid-template-columns:repeat(2,minmax(0,1fr))}}
    .m{background:var(--bg);border:1px solid var(--line);border-radius:16px;padding:14px 16px;min-width:0}
    .m-label{font-size:12px;color:var(--ink-muted)}
    .m-val{font-size:20px;font-weight:500;margin-top:6px;letter-spacing:-.02em}
    .shot{width:100%;border-radius:16px;border:1px solid var(--line);display:block;background:#000}
    .cmd-box{margin-top:20px;background:var(--surface-code);border:1px solid var(--line);border-radius:9999px;padding:10px 12px 10px 18px;display:flex;align-items:center;justify-content:space-between;gap:12px;min-width:0;max-width:100%}
    .cmd-box code{font-family:inherit;font-size:13px;color:var(--ink-code);min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .btn{background:var(--btn-bg);color:var(--btn-ink);border:0;border-radius:9999px;padding:8px 16px;font-family:inherit;font-size:13px;font-weight:500;cursor:pointer;white-space:nowrap}
    .btn:hover{opacity:.88}
    .btn-glass{background:var(--glass);color:var(--ink)}
    .badge-row{margin-top:14px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
    .section-pill{display:inline-flex;align-items:center;background:var(--glass);color:var(--ink);border-radius:9999px;padding:6px 14px;font-size:13px;margin:40px 0 16px}
    .layer-card{background:var(--surface);border:1px solid var(--line);border-radius:24px;overflow:hidden}
    .layer-tbl{width:100%;border-collapse:collapse;font-size:14px}
    .layer-tbl th{text-align:left;padding:14px 18px;font-size:12px;font-weight:500;color:var(--ink-muted);border-bottom:1px solid var(--line)}
    .layer-tbl td{padding:14px 18px;border-bottom:1px solid var(--line);vertical-align:top}
    .layer-tbl tr:last-child td{border-bottom:0}
    .l-id{font-weight:500;white-space:nowrap}
    .l-ms{color:var(--ink-muted);white-space:nowrap}
    .l-out{color:var(--ink)}
    .st{display:inline-block;padding:3px 10px;border-radius:9999px;font-size:12px;font-weight:500}
    .st-pass{background:var(--glass);color:var(--ink)}
    .st-warn{background:#b45309;color:#fbfef9}
    .st-fail{background:var(--outlier);color:var(--outlier-ink)}
    .st-err{background:#525252;color:#fbfef9}
    .finding{background:var(--surface);border:1px solid var(--line);border-radius:24px;padding:22px 24px;margin-bottom:12px}
    .finding-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:13px}
    .pill-sev{padding:3px 10px;border-radius:9999px;font-size:12px;font-weight:500;text-transform:uppercase}
    .pill-critical{background:#991b1b;color:#fbfef9}
    .pill-high{background:var(--outlier);color:var(--outlier-ink)}
    .pill-medium{background:#b45309;color:#fbfef9}
    .pill-low{background:var(--glass);color:var(--ink)}
    .layer-tag{background:var(--glass);color:var(--ink);padding:3px 10px;border-radius:9999px;font-size:12px}
    .attr{color:var(--ink-muted)}
    .finding h2{margin:12px 0 8px;font-size:18px;font-weight:500;letter-spacing:-.015em}
    .rescan-note{font-size:13px;color:var(--ink-muted);margin-top:10px;min-height:18px}
    .rescan-note.err-note{color:var(--outlier-text)}
    .detail{font-size:14px;color:var(--ink-muted);line-height:1.5}
    .fix{margin-top:10px;font-size:14px;color:var(--ink)}
    .pass-card{background:var(--surface);border:1px solid var(--line);border-radius:24px;padding:28px}
    .pass-card strong{font-size:18px;font-weight:500}
    .pass-card p{margin-top:8px;font-size:14px;color:var(--ink-muted)}
    .scan-form{display:flex;gap:8px;margin-top:36px;background:var(--surface);border:1px solid var(--line);border-radius:9999px;padding:8px 8px 8px 20px}
    .scan-form input{flex:1;border:0;outline:0;background:transparent;font-family:inherit;font-size:14px;color:var(--ink)}
    .scan-form input::placeholder{color:var(--ink-muted)}
    .err{margin-top:10px;font-size:13px;color:var(--outlier-text)}
  </style>
  <script>(() => { try { const s = localStorage.getItem("scout-theme"); if (s === "light" || s === "dark") document.documentElement.setAttribute("data-theme", s); } catch {} })();</script>
</head>
<body>
  <div class="nav-wrap">
    <nav class="nav-pill">
      <a href="/" class="brand">
        <img src="/brand/scout-mark-animated.svg" alt="scout" width="24" height="24" />
        <span>scout</span>
      </a>
      <div class="nav-links">
        <a href="/docs">Docs</a>
        <a href="/SKILL.md">SKILL.md</a>
        <a href="https://github.com/acoyfellow/scout" target="_blank" rel="noreferrer" aria-label="GitHub" title="GitHub" style="display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:9999px">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"/></svg>
        </a>
        <button id="theme-toggle" type="button" aria-label="Toggle color theme" title="Toggle color theme" style="background:transparent;color:inherit;border:0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:9999px"></button>
      </div>
    </nav>
  </div>

  <main class="wrap">
    <section class="hero">
      <div class="card">
        <div class="grade-row">
          <div class="grade">${esc(report.grade)}</div>
          <div class="grade-meta">
            <h1 class="host"><a href="${esc(report.url)}" target="_blank" rel="noreferrer">${esc(displayTarget)}</a></h1>
            ${pageTitleLine ? `<div class="page-title" title="${esc(pageTitleLine)}">${esc(pageTitleLine)}</div>` : ""}
            <div class="sub">${report.score} / 100 · ${report.durationMs}ms · ${esc(report.scannedAt.slice(0, 16).replace("T", " "))} UTC</div>
          </div>
        </div>
        <div class="metrics">
          <div class="m"><div class="m-label">Findings</div><div class="m-val">${report.findings.length}</div></div>
          <div class="m"><div class="m-label">Unused JS</div><div class="m-val">${report.metrics.unusedJsKb}KB</div></div>
          <div class="m"><div class="m-label">Idle DOM</div><div class="m-val">${report.metrics.idleMutationsPerSec}/s</div></div>
          <div class="m"><div class="m-label">Requests</div><div class="m-val">${report.metrics.requests}</div></div>
        </div>
        <div class="cmd-box">
          <code>${esc(cliCmd)}</code>
          <button class="btn" id="copy-cli">Copy CLI</button>
        </div>
        <div class="badge-row">
          <img src="${esc(badgeUrl)}" alt="scout badge" height="24" />
          <button class="btn btn-glass" id="copy-badge" type="button">Copy Badge</button>
          <button class="btn btn-glass" id="rescan-btn" type="button">Re-scan</button>
        </div>
        <div class="rescan-note" id="rescan-status" role="status" aria-live="polite"></div>
      </div>

      <div class="card" style="padding:14px">
        <img class="shot" src="${esc(shotUrl)}" alt="Screenshot of ${esc(report.host)}" />
        <div class="sub" style="margin-top:8px">Scanned ${esc(scannedAge)} · ${report.durationMs}ms · passive cold-load check</div>
      </div>
    </section>

    <div class="section-pill">Layer-by-Layer Output · ${report.layers.length} Passive Layers</div>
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

    <div class="section-pill">Findings · ${report.findings.length}</div>
    ${findingsHtml}

    <form class="scan-form" id="scan-form">
      <input id="scan-input" type="text" aria-label="Website URL to scan" placeholder="Scan another public URL (e.g. linear.app)" value="" autocomplete="off" />
      <button class="btn" type="submit" id="scan-submit">Scan URL</button>
    </form>
    <div class="err" id="scan-err" role="alert"></div>
  </main>

  <script>
    const copyText = async (txt, btn, label) => {
      try { await navigator.clipboard.writeText(txt); } catch {}
      const prev = btn.textContent;
      btn.textContent = label;
      setTimeout(() => { btn.textContent = prev; }, 1200);
    };
    document.getElementById("copy-cli").addEventListener("click", (e) => copyText(${JSON.stringify(cliCmd)}, e.target, "Copied"));
    document.getElementById("copy-badge").addEventListener("click", (e) => copyText(${JSON.stringify(mdBadge)}, e.target, "Copied"));
    const resetScanControls = () => {
      const btn = document.getElementById("scan-submit");
      const rescanBtn = document.getElementById("rescan-btn");
      const input = document.getElementById("scan-input");
      if (btn) { btn.textContent = "Scan URL"; btn.disabled = false; btn.removeAttribute("aria-busy"); }
      if (rescanBtn) { rescanBtn.textContent = "Re-scan"; rescanBtn.disabled = false; rescanBtn.removeAttribute("aria-busy"); }
      if (input) { input.readOnly = false; input.disabled = false; }
    };
    window.addEventListener("pageshow", resetScanControls);
    const runScan = async (url, refresh) => {
      const errEl = document.getElementById("scan-err");
      const statusEl = document.getElementById("rescan-status");
      const btn = document.getElementById("scan-submit");
      const rescanBtn = document.getElementById("rescan-btn");
      errEl.textContent = "";
      if (statusEl) { statusEl.textContent = ""; statusEl.className = "rescan-note"; }
      if (refresh) {
        rescanBtn.textContent = "Re-scanning...";
        rescanBtn.disabled = true;
        rescanBtn.setAttribute("aria-busy", "true");
        if (statusEl) statusEl.textContent = "Running fresh browser scan...";
      } else {
        btn.textContent = "Scanning...";
        btn.disabled = true;
        btn.setAttribute("aria-busy", "true");
      }
      try {
        const res = await fetch("/api/scan", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ url, refresh })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.reportUrl) {
          const msg = data.error || ("Scan failed (HTTP " + res.status + ")");
          if (refresh && statusEl) { statusEl.textContent = msg; statusEl.className = "rescan-note err-note"; }
          else errEl.textContent = msg;
          resetScanControls();
          return;
        }
        if (refresh && data.cached && data.cooldownRemainingSec > 0) {
          const mins = Math.ceil(data.cooldownRemainingSec / 60);
          const msg = "Cached report is fresh — re-scan unlocks in ~" + mins + "m.";
          if (statusEl) { statusEl.textContent = msg; statusEl.className = "rescan-note"; }
          else errEl.textContent = msg;
          resetScanControls();
          return;
        }
        resetScanControls();
        if (data.reportUrl === window.location.href) {
          window.location.reload();
        } else {
          window.location.href = data.reportUrl;
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Network error";
        if (refresh && statusEl) { statusEl.textContent = msg; statusEl.className = "rescan-note err-note"; }
        else errEl.textContent = msg;
        resetScanControls();
      }
    };
    document.getElementById("scan-form").addEventListener("submit", (e) => {
      e.preventDefault();
      const v = document.getElementById("scan-input").value.trim();
      if (v) runScan(v, false);
    });
    document.getElementById("rescan-btn").addEventListener("click", () => runScan(${JSON.stringify(report.url)}, true));
    const themeBtn = document.getElementById("theme-toggle");
    const currentTheme = () => {
      const a = document.documentElement.getAttribute("data-theme");
      if (a === "light" || a === "dark") return a;
      return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    };
    const sunSvg = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
    const moonSvg = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"/></svg>';
    const syncThemeLabel = () => { themeBtn.innerHTML = currentTheme() === "dark" ? sunSvg : moonSvg; };
    syncThemeLabel();
    themeBtn.addEventListener("click", () => {
      const next = currentTheme() === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try { localStorage.setItem("scout-theme", next); } catch {}
      syncThemeLabel();
    });
  </script>
</body>
</html>`
}
