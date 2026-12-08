import type { PublicScanReport } from "./scanner"

const esc = (s: string): string =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")

export const renderBadgeSvg = (report: PublicScanReport): string => {
  const rightText = `${report.grade} · ${report.findings.length === 0 ? "0 issues" : `${report.findings.length} ${report.findings.length === 1 ? "finding" : "findings"}`}`
  const rightColor = report.findings.length === 0 ? "#fbfef9" : "#e85d24"
  const rightInk = report.findings.length === 0 ? "#141414" : "#fbfef9"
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
  const cliCmd = `npx github:acoyfellow/scout sweep ${report.url} --inject --agent`
  const mdBadge = `[![scout](${badgeUrl})](${reportUrl})`
  const hasFaults = report.findings.length > 0

  const layersRowsHtml = report.layers
    .map((l) => {
      const st = l.status ?? (l.findings === 0 ? "pass" : "fail")
      const badgeCls = st === "pass" ? "st-pass" : "st-fail"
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
      ? `<div class="pass-card">
          <strong>0 findings across all ${report.layers.length} passive layers.</strong>
          <p>Zero runtime console errors, zero failed requests, zero idle DOM churn, and clean mobile layout on cold load.</p>
        </div>`
      : report.findings
          .map(
            (f) => `<article class="finding">
              <div class="finding-head">
                <span class="pill-fault">${esc(f.severity)}</span>
                <span class="layer-tag">${esc(f.layer)}</span>
                <span class="attr">${esc(f.attribution)}</span>
              </div>
              <h3>${esc(f.title)}</h3>
              <p class="detail">${esc(f.detail)}</p>
              <p class="fix">Fix — ${esc(f.fixHint)}</p>
            </article>`
          )
          .join("\n")

  const ogDesc = `${report.host} scored ${report.grade} (${report.score}/100) on Scout: ${report.findings.length} finding(s), ${report.metrics.unusedJsKb}KB unused JS, ${report.metrics.idleMutationsPerSec}/s idle DOM mutations.`

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(report.host)} — ${esc(report.grade)} (${report.score}/100) · scout</title>
  <meta name="description" content="${esc(ogDesc)}" />
  <link rel="canonical" href="${esc(reportUrl)}" />
  <link rel="icon" href="/brand/scout-favicon.svg" type="image/svg+xml" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${esc(report.host)} scored ${esc(report.grade)} (${report.score}/100) on Scout" />
  <meta property="og:description" content="${esc(ogDesc)}" />
  <meta property="og:url" content="${esc(reportUrl)}" />
  <meta property="og:image" content="${esc(shotUrl)}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${esc(report.host)} — ${esc(report.grade)} (${report.score}/100) · scout" />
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
    .nav-links{display:flex;align-items:center;gap:16px;font-size:14px;color:var(--ink-muted)}
    .nav-links a:hover{color:var(--ink)}
    .wrap{max-width:1040px;margin:0 auto;padding:56px 24px 96px}
    .hero{display:grid;grid-template-columns:1fr 340px;gap:28px;align-items:start}
    @media(max-width:860px){.hero{grid-template-columns:1fr}}
    .card{background:var(--surface);border:1px solid var(--line);border-radius:24px;padding:28px}
    .grade-row{display:flex;align-items:center;gap:22px}
    .grade{width:84px;height:84px;border-radius:22px;display:flex;align-items:center;justify-content:center;font-size:38px;font-weight:500;letter-spacing:-.03em;flex-shrink:0;background:${hasFaults ? "var(--outlier)" : "var(--btn-bg)"};color:${hasFaults ? "var(--outlier-ink)" : "var(--btn-ink)"}}
    .host{font-size:clamp(24px,3.2vw,34px);font-weight:400;letter-spacing:-.025em;line-height:1.1;word-break:break-all}
    .sub{font-size:14px;color:var(--ink-muted);margin-top:8px}
    .metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-top:24px}
    @media(max-width:600px){.metrics{grid-template-columns:repeat(2,1fr)}}
    .m{background:var(--bg);border:1px solid var(--line);border-radius:16px;padding:14px 16px}
    .m-label{font-size:12px;color:var(--ink-muted)}
    .m-val{font-size:20px;font-weight:500;margin-top:6px;letter-spacing:-.02em}
    .shot{width:100%;border-radius:16px;border:1px solid var(--line);display:block;background:#000}
    .cmd-box{margin-top:20px;background:var(--surface-code);border:1px solid var(--line);border-radius:9999px;padding:10px 12px 10px 18px;display:flex;align-items:center;justify-content:space-between;gap:12px}
    .cmd-box code{font-family:inherit;font-size:13px;color:var(--ink-code);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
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
    .st-fail{background:var(--outlier);color:var(--outlier-ink)}
    .finding{background:var(--surface);border:1px solid var(--line);border-radius:24px;padding:22px 24px;margin-bottom:12px}
    .finding-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap;font-size:13px}
    .pill-fault{background:var(--outlier);color:var(--outlier-ink);padding:3px 10px;border-radius:9999px;font-size:12px;font-weight:500;text-transform:uppercase}
    .layer-tag{background:var(--glass);color:var(--ink);padding:3px 10px;border-radius:9999px;font-size:12px}
    .attr{color:var(--ink-muted)}
    .finding h3{margin:12px 0 8px;font-size:18px;font-weight:500;letter-spacing:-.015em}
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
        <a href="/brand/">Brand</a>
        <a href="https://github.com/acoyfellow/scout" target="_blank" rel="noreferrer">GitHub</a>
        <button class="btn btn-glass" id="theme-toggle" type="button" aria-label="Toggle color theme" style="padding:5px 12px;font-size:12px">Theme</button>
      </div>
    </nav>
  </div>

  <div class="wrap">
    <section class="hero">
      <div class="card">
        <div class="grade-row">
          <div class="grade">${esc(report.grade)}</div>
          <div>
            <h1 class="host">${esc(report.host)}</h1>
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
          <button class="btn btn-glass" id="copy-badge">Copy Badge</button>
          <button class="btn btn-glass" id="rescan-btn">Re-scan</button>
        </div>
      </div>

      <div class="card" style="padding:14px">
        <img class="shot" src="${esc(shotUrl)}" alt="Screenshot of ${esc(report.host)}" />
        <div style="padding:12px 6px 2px;font-size:13px;color:var(--graphite)">
          1280×800 · Cloudflare Browser Rendering
        </div>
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
      <input id="scan-input" type="text" placeholder="Scan another public URL (e.g. linear.app)" value="" autocomplete="off" />
      <button class="btn" type="submit" id="scan-submit">Scan URL</button>
    </form>
    <div class="err" id="scan-err"></div>
  </div>

  <script>
    const copyText = async (txt, btn, label) => {
      try { await navigator.clipboard.writeText(txt); } catch {}
      const prev = btn.textContent;
      btn.textContent = label;
      setTimeout(() => { btn.textContent = prev; }, 1200);
    };
    document.getElementById("copy-cli").addEventListener("click", (e) => copyText(${JSON.stringify(cliCmd)}, e.target, "Copied"));
    document.getElementById("copy-badge").addEventListener("click", (e) => copyText(${JSON.stringify(mdBadge)}, e.target, "Copied"));
    const runScan = async (url, refresh) => {
      const errEl = document.getElementById("scan-err");
      const btn = document.getElementById("scan-submit");
      errEl.textContent = "";
      btn.textContent = "Scanning...";
      btn.disabled = true;
      try {
        const res = await fetch("/api/scan", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ url, refresh })
        });
        const data = await res.json();
        if (!res.ok || !data.reportUrl) {
          errEl.textContent = data.error || "Scan failed";
          btn.textContent = "Scan URL";
          btn.disabled = false;
          return;
        }
        window.location.href = data.reportUrl;
      } catch (e) {
        errEl.textContent = e instanceof Error ? e.message : "Network error";
        btn.textContent = "Scan URL";
        btn.disabled = false;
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
    const syncThemeLabel = () => { themeBtn.textContent = currentTheme() === "dark" ? "Light" : "Dark"; };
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
