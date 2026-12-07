import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "..")
const OUT = path.join(ROOT, "client/public/brand")
mkdirSync(OUT, { recursive: true })

const GRID_REST_TILES = `    <rect x="58" y="58" width="36" height="36" rx="10"/>
    <rect x="58" y="110" width="36" height="36" rx="10"/>
    <rect x="58" y="162" width="36" height="36" rx="10"/>
    <rect x="110" y="58" width="36" height="36" rx="10"/>
    <rect x="110" y="110" width="36" height="36" rx="10"/>
    <rect x="110" y="162" width="36" height="36" rx="10"/>
    <rect x="162" y="110" width="36" height="36" rx="10"/>
    <rect x="162" y="162" width="36" height="36" rx="10"/>`

const markSvg = (mode) => {
  if (mode === "color") {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <rect x="16" y="16" width="224" height="224" rx="56" fill="#141312"/>
  <g fill="#faf7f2">
${GRID_REST_TILES}
  </g>
  <rect x="162" y="58" width="36" height="36" rx="10" fill="#ea580c"/>
</svg>
`
  }

  if (mode === "animated" || mode === "animated-light") {
    const isLight = mode === "animated-light"
    const bg = isLight ? "#faf7f2" : "#141312"
    const tile = isLight ? "#141312" : "#faf7f2"
    const strokeBox = isLight ? ' stroke="#dfd6c7" stroke-width="4"' : ""
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <style>
    .t {
      animation: scout-scan 4.6s cubic-bezier(0.4, 0, 0.2, 1) infinite both;
    }
    .c2 { animation-delay: 0.16s; }
    .c3 { animation-delay: 0.32s; }
    .o {
      animation: scout-snap 4.6s infinite both;
      will-change: transform;
    }
    @keyframes scout-scan {
      0%, 48% { opacity: 1; }
      54% { opacity: 0.32; }
      62%, 100% { opacity: 1; }
    }
    @keyframes scout-snap {
      0%, 38% {
        transform: translate3d(0, 0, 0);
        animation-timing-function: cubic-bezier(0.45, 0, 0.25, 1);
      }
      47%, 68% {
        transform: translate3d(10px, -10px, 0);
        animation-timing-function: cubic-bezier(0.34, 1.32, 0.56, 1);
      }
      77%, 100% {
        transform: translate3d(0, 0, 0);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .t, .o { animation: none; }
    }
  </style>
  <rect x="16" y="16" width="224" height="224" rx="56" fill="${bg}"${strokeBox}/>
  <g fill="${tile}">
    <rect class="t" x="58" y="58" width="36" height="36" rx="10"/>
    <rect class="t" x="58" y="110" width="36" height="36" rx="10"/>
    <rect class="t" x="58" y="162" width="36" height="36" rx="10"/>
    <rect class="t c2" x="110" y="58" width="36" height="36" rx="10"/>
    <rect class="t c2" x="110" y="110" width="36" height="36" rx="10"/>
    <rect class="t c2" x="110" y="162" width="36" height="36" rx="10"/>
    <rect class="t c3" x="162" y="110" width="36" height="36" rx="10"/>
    <rect class="t c3" x="162" y="162" width="36" height="36" rx="10"/>
  </g>
  <rect class="o" x="162" y="58" width="36" height="36" rx="10" fill="#ea580c"/>
</svg>
`
  }

  if (mode === "favicon") {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <rect x="2" y="2" width="60" height="60" rx="15" fill="#141312"/>
  <g fill="#faf7f2">
    <rect x="12" y="12" width="10" height="10" rx="2.5"/>
    <rect x="12" y="27" width="10" height="10" rx="2.5"/>
    <rect x="12" y="42" width="10" height="10" rx="2.5"/>
    <rect x="27" y="12" width="10" height="10" rx="2.5"/>
    <rect x="27" y="27" width="10" height="10" rx="2.5"/>
    <rect x="27" y="42" width="10" height="10" rx="2.5"/>
    <rect x="42" y="27" width="10" height="10" rx="2.5"/>
    <rect x="42" y="42" width="10" height="10" rx="2.5"/>
  </g>
  <rect x="42" y="12" width="10" height="10" rx="2.5" fill="#ea580c"/>
</svg>
`
  }

  if (mode === "bw-dark" || mode === "bw-light") {
    const fg = mode === "bw-dark" ? "#141312" : "#faf7f2"
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <rect x="20" y="20" width="216" height="216" rx="52" stroke="${fg}" stroke-width="12"/>
  <g fill="${fg}">
${GRID_REST_TILES}
  </g>
  <rect x="166" y="62" width="28" height="28" rx="7" stroke="${fg}" stroke-width="8"/>
</svg>
`
  }

  const bg = mode === "solid-dark" ? "#141312" : "#faf7f2"
  const fg = mode === "solid-dark" ? "#faf7f2" : "#141312"
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <rect x="16" y="16" width="224" height="224" rx="56" fill="${bg}"/>
  <g fill="${fg}">
${GRID_REST_TILES}
  </g>
  <rect x="166" y="62" width="28" height="28" rx="7" stroke="${fg}" stroke-width="8"/>
</svg>
`
}

const wordmarkSvg = (fg, accent) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 92" fill="none">
  <text x="8" y="66" fill="${fg}" font-family="'Google Sans Flex','Google Sans',system-ui,sans-serif" font-size="68" font-weight="600" letter-spacing="-2.4">scout<tspan fill="${accent}">.</tspan></text>
</svg>
`

const lockupSvg = (theme) => {
  const fg = theme === "dark" ? "#faf7f2" : "#141312"
  const sub = theme === "dark" ? "#a09990" : "#575049"
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 560 144" fill="none">
  <g transform="translate(8 8) scale(0.5)">
    <rect x="16" y="16" width="224" height="224" rx="56" fill="#141312"/>
    <g fill="#faf7f2">
${GRID_REST_TILES}
    </g>
    <rect x="162" y="58" width="36" height="36" rx="10" fill="#ea580c"/>
  </g>
  <text x="160" y="84" fill="${fg}" font-family="'Google Sans Flex','Google Sans',system-ui,sans-serif" font-size="68" font-weight="600" letter-spacing="-2.4">scout</text>
  <text x="162" y="114" fill="${sub}" font-family="'Google Sans Mono',ui-monospace,monospace" font-size="16" letter-spacing="1.4">4-PLANE AGENT VERIFICATION</text>
</svg>
`
}

const constructionSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 840 320" fill="none">
  <rect width="840" height="320" rx="12" fill="#141312"/>
  <g stroke="#2a2724" stroke-width="1">
    ${Array.from({ length: 21 }, (_, i) => `<line x1="${i * 42}" y1="0" x2="${i * 42}" y2="320"/>`).join("")}
    ${Array.from({ length: 9 }, (_, i) => `<line x1="0" y1="${i * 40}" x2="840" y2="${i * 40}"/>`).join("")}
  </g>
  <g transform="translate(84 32)">
    <rect x="16" y="16" width="224" height="224" rx="56" stroke="#5b9cff" stroke-width="1.2" stroke-dasharray="4 4"/>
    <line x1="58" y1="0" x2="58" y2="256" stroke="#5b9cff" stroke-width="1" stroke-opacity="0.35"/>
    <line x1="110" y1="0" x2="110" y2="256" stroke="#5b9cff" stroke-width="1" stroke-opacity="0.35"/>
    <line x1="162" y1="0" x2="162" y2="256" stroke="#5b9cff" stroke-width="1" stroke-opacity="0.35"/>
    <line x1="198" y1="0" x2="198" y2="256" stroke="#5b9cff" stroke-width="1" stroke-opacity="0.35"/>
    <line x1="0" y1="58" x2="256" y2="58" stroke="#5b9cff" stroke-width="1" stroke-opacity="0.35"/>
    <line x1="0" y1="198" x2="256" y2="198" stroke="#5b9cff" stroke-width="1" stroke-opacity="0.35"/>
    <g fill="#faf7f2">
${GRID_REST_TILES}
    </g>
    <rect x="162" y="58" width="36" height="36" rx="10" fill="#ea580c"/>
    <rect x="172" y="48" width="36" height="36" rx="10" stroke="#fb923c" stroke-width="1.5" stroke-dasharray="4 3"/>
  </g>
  <g fill="#a09990" font-family="'Google Sans Mono',ui-monospace,monospace" font-size="13">
    <text x="410" y="72" fill="#faf7f2" font-weight="600">OUTLIER GRID SPEC (256 × 256)</text>
    <text x="410" y="106">Squircle container     224 × 224 · rx = 56</text>
    <text x="410" y="134">3×3 tile module        36 × 36 · rx = 10</text>
    <text x="410" y="162">Pitch &amp; gutter         52px pitch · 16px gap</text>
    <text x="410" y="190">Outlier cell (NE)      #ea580c · +10px / -10px drift</text>
    <text x="410" y="218">Motion primitives      translate3d + opacity only</text>
    <text x="410" y="252" fill="#f97316">Clear space            >= 0.25 × mark height</text>
  </g>
</svg>
`

const ogSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" fill="none">
  <rect width="1200" height="630" fill="#faf7f2"/>
  <g stroke="#ea580c" stroke-opacity="0.07" stroke-width="1">
    ${Array.from({ length: 41 }, (_, i) => `<line x1="${i * 30}" y1="0" x2="${i * 30}" y2="630"/>`).join("")}
    ${Array.from({ length: 22 }, (_, i) => `<line x1="0" y1="${i * 30}" x2="1200" y2="${i * 30}"/>`).join("")}
  </g>
  <g transform="translate(88 76) scale(0.38)">
    <rect x="16" y="16" width="224" height="224" rx="56" fill="#141312"/>
    <g fill="#faf7f2">
${GRID_REST_TILES}
    </g>
    <rect x="162" y="58" width="36" height="36" rx="10" fill="#ea580c"/>
  </g>
  <text x="206" y="138" fill="#ea580c" font-family="'Google Sans Mono',ui-monospace,monospace" font-size="22" font-weight="600" letter-spacing="3">SCOUT · 4-PLANE AGENT VERIFICATION ENGINE</text>
  <text x="88" y="256" fill="#1a1614" font-family="'Google Sans Flex','Google Sans',system-ui,sans-serif" font-size="66" font-weight="600" letter-spacing="-2">Catch bugs, races &amp; leaks</text>
  <text x="88" y="330" fill="#1a1614" font-family="'Google Sans Flex','Google Sans',system-ui,sans-serif" font-size="66" font-weight="600" letter-spacing="-2">in one sweep.</text>
  <rect x="88" y="392" width="490" height="152" rx="16" fill="#ffffff" stroke="#ded5c7" stroke-width="2"/>
  <text x="118" y="432" fill="#575049" font-family="'Google Sans Mono',ui-monospace,monospace" font-size="18" font-weight="600">19 PLUGGABLE LAYERS · 4 PLANES</text>
  <text x="118" y="488" fill="#1a1614" font-family="'Google Sans Mono',ui-monospace,monospace" font-size="38" font-weight="600">runtime + formal</text>
  <text x="118" y="524" fill="#575049" font-family="'Google Sans Flex',sans-serif" font-size="18">CDP, a11y, taint, races, Spock, Semguard &amp; @mutant.</text>
  <rect x="614" y="392" width="498" height="152" rx="16" fill="#fff4eb" stroke="#ea580c" stroke-width="2.5"/>
  <text x="644" y="432" fill="#c2410c" font-family="'Google Sans Mono',ui-monospace,monospace" font-size="18" font-weight="600">FAST VERIFY + SELF-RATCHET</text>
  <text x="644" y="488" fill="#c2410c" font-family="'Google Sans Mono',ui-monospace,monospace" font-size="38" font-weight="600">verify in ~2s</text>
  <text x="644" y="524" fill="#1a1614" font-family="'Google Sans Flex',sans-serif" font-size="18">Turn fixed runtime bugs into permanent 1ms guards.</text>
</svg>
`

const files = {
  "scout-mark.svg": markSvg("color"),
  "scout-mark-animated.svg": markSvg("animated"),
  "scout-mark-animated-light.svg": markSvg("animated-light"),
  "scout-favicon.svg": markSvg("favicon"),
  "scout-mark-bw-dark.svg": markSvg("bw-dark"),
  "scout-mark-bw-light.svg": markSvg("bw-light"),
  "scout-mark-solid-dark.svg": markSvg("solid-dark"),
  "scout-mark-solid-light.svg": markSvg("solid-light"),
  "scout-wordmark-dark.svg": wordmarkSvg("#faf7f2", "#ea580c"),
  "scout-wordmark-light.svg": wordmarkSvg("#141312", "#ea580c"),
  "scout-wordmark-mono-light.svg": wordmarkSvg("#faf7f2", "#faf7f2"),
  "scout-lockup-dark.svg": lockupSvg("dark"),
  "scout-lockup-light.svg": lockupSvg("light"),
  "construction.svg": constructionSvg,
  "scout-og.svg": ogSvg
}

for (const [name, content] of Object.entries(files)) {
  writeFileSync(path.join(OUT, name), content)
}

const brandHtml = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>scout brand</title>
<link rel="icon" href="scout-favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:opsz,wght@6..144,300..700&family=Google+Sans+Mono:wght@400;500;600&display=swap">
<style>
:root{
  --bg:#141312;--side:#181614;--raise:#1f1d1a;--line:#2a2724;--text:#f5f3ef;--dim:#a09990;--faint:#6e6860;--orange:#ea580c;--ember:#fb923c;
  --sans:"Google Sans Flex","Google Sans",system-ui,sans-serif;
  --mono:"Google Sans Mono",ui-monospace,monospace;
}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:400 14px/1.55 var(--sans);-webkit-font-smoothing:antialiased}
.wrap{max-width:1040px;margin:0 auto;padding:52px 28px 88px}
header{display:flex;align-items:center;justify-content:space-between;gap:24px;padding-bottom:36px;border-bottom:1px solid var(--line)}
header p{margin:4px 0 0;color:var(--dim)}
header a{color:var(--ember);text-decoration:none}
header a:hover{text-decoration:underline}
h1{font-size:22px;font-weight:600;margin:0;letter-spacing:-.02em}
h2{font-size:16px;font-weight:600;margin:0 0 6px;letter-spacing:-.01em}
section{padding:44px 0;border-bottom:1px solid var(--line)}
.lede{color:var(--dim);margin:0 0 22px;max-width:64ch}
.grid{display:grid;gap:16px}
.g2{grid-template-columns:repeat(2,1fr)}
.g3{grid-template-columns:repeat(3,1fr)}
.g4{grid-template-columns:repeat(4,1fr)}
@media(max-width:760px){.g2,.g3,.g4{grid-template-columns:1fr 1fr}}
@media(max-width:520px){.g2,.g3,.g4{grid-template-columns:1fr}}
.tile{border-radius:12px;padding:32px 24px 36px;display:grid;place-items:center;min-height:200px;position:relative;box-shadow:inset 0 0 0 1px var(--line)}
.tile.paper{background:#faf7f2;box-shadow:none}
.tile.ink{background:#141312}
.tile.raise{background:var(--raise)}
.tile.orange{background:#ea580c}
.tile small{position:absolute;left:12px;bottom:10px;font:400 11.5px var(--mono);color:var(--faint)}
.tile.paper small{color:#8c8780}
.tile.orange small{color:#fff4eb}
.tile img{max-width:100%;display:block}
code{font:400 .9em var(--mono)}
.big-sw{border-radius:12px;padding:20px;min-height:132px;display:flex;flex-direction:column;justify-content:flex-end;gap:2px;cursor:pointer;border:1px solid rgba(127,127,127,.2)}
.big-sw b{font-weight:600}
.big-sw code{opacity:.85}
.type .row{display:grid;grid-template-columns:170px 1fr;gap:20px;align-items:baseline;padding:14px 0;border-bottom:1px solid var(--line)}
.type .row > span{color:var(--faint);font:400 12px var(--mono)}
@media(max-width:600px){.type .row{grid-template-columns:1fr;gap:4px}}
.sizes{display:flex;align-items:flex-end;gap:28px;flex-wrap:wrap}
.sizes figure{margin:0;display:grid;gap:8px;justify-items:center}
figcaption{font:400 12px var(--mono);color:var(--faint)}
.clear{position:relative;display:inline-block;padding:44px}
.clear::before{content:"";position:absolute;inset:0;border:1px dashed #5b9cff;border-radius:6px}
.clear::after{content:"";position:absolute;inset:44px;border:1px solid rgba(91,156,255,.35)}
.btab{display:flex;align-items:center;gap:8px;background:#2a2724;color:#f5f3ef;padding:8px 14px;border-radius:8px 8px 0 0;width:240px;font-size:13px}
.btab.l{background:#eceae6;color:#171717}
.files{width:100%;border-collapse:collapse}
.files td{padding:9px 0;border-bottom:1px solid var(--line);vertical-align:top}
.files td:first-child{width:300px;font-family:var(--mono);font-size:13px}
.files a{color:var(--text);text-decoration:none}
.files a:hover{color:var(--ember);text-decoration:underline}
.toast{position:fixed;right:20px;bottom:20px;background:#ea580c;color:#fff;padding:8px 14px;border-radius:8px;font:500 12px var(--mono);opacity:0;pointer-events:none;transition:opacity .15s}
.toast.on{opacity:1}
</style>
</head>
<body>
<div class="wrap">
<header>
  <div>
    <h1>scout brand</h1>
    <p>Outlier Grid mark, animated sweep-and-snap, monochrome variants, construction, colour, type, and OG card. Generated by <code>scripts/build-brand.mjs</code> · <a href="/">Back to scout</a></p>
  </div>
  <img src="scout-wordmark-dark.svg" width="136" alt="scout">
</header>

<section>
  <h2>Mark &amp; Lockups</h2>
  <p class="lede">A Swiss 3×3 precision tile grid where eight cells hold drafting-paper calm and the north-east cell carries Signal Orange — one anomaly isolated cleanly at every scale from 256px down to 16px.</p>
  <div class="grid g2">
    <div class="tile ink"><img src="scout-mark.svg" width="168" alt="scout mark on dark"><small>scout-mark.svg · dark</small></div>
    <div class="tile paper"><img src="scout-mark.svg" width="168" alt="scout mark on paper"><small>scout-mark.svg · paper</small></div>
    <div class="tile raise"><img src="scout-lockup-dark.svg" width="380" alt="scout lockup dark"><small>scout-lockup-dark.svg</small></div>
    <div class="tile paper"><img src="scout-lockup-light.svg" width="380" alt="scout lockup light"><small>scout-lockup-light.svg</small></div>
  </div>
</section>

<section>
  <h2>Animated Mark</h2>
  <p class="lede">The orange outlier slips 10px off-grid, a crisp column scan sweeps left-to-right across the grid, and the tile snaps back into register. Pure GPU <code>translate3d</code> + <code>opacity</code> — zero clipping, zero rotation drift, honors <code>prefers-reduced-motion: reduce</code>.</p>
  <div class="grid g3">
    <div class="tile ink"><img src="scout-mark-animated.svg" width="168" alt="scout animated mark dark"><small>scout-mark-animated.svg · dark</small></div>
    <div class="tile paper"><img src="scout-mark-animated-light.svg" width="168" alt="scout animated mark light"><small>scout-mark-animated-light.svg · light</small></div>
    <div class="tile ink">
      <div class="sizes">
        <figure><img src="scout-mark-animated.svg" width="64" alt=""><figcaption>64px</figcaption></figure>
        <figure><img src="scout-mark-animated.svg" width="32" alt=""><figcaption>32px</figcaption></figure>
        <figure><img src="scout-mark-animated.svg" width="16" alt=""><figcaption>16px</figcaption></figure>
      </div>
      <small>live scale check</small>
    </div>
  </div>
</section>

<section>
  <h2>Black &amp; White (Monochrome)</h2>
  <p class="lede">Single-colour vector geometry where the north-east outlier cell becomes a crisp hollow square — unmistakable in 1-bit print, stickers, and CLI badges.</p>
  <div class="grid g3">
    <div class="tile paper"><img src="scout-mark-bw-dark.svg" width="144" alt="scout mono black"><small>scout-mark-bw-dark.svg</small></div>
    <div class="tile ink"><img src="scout-mark-bw-light.svg" width="144" alt="scout mono white"><small>scout-mark-bw-light.svg</small></div>
    <div class="tile orange"><img src="scout-mark-bw-light.svg" width="144" alt="scout mono on orange"><small>scout-mark-bw-light.svg on orange</small></div>
    <div class="tile paper"><img src="scout-mark-solid-dark.svg" width="144" alt="scout solid dark"><small>scout-mark-solid-dark.svg</small></div>
    <div class="tile ink"><img src="scout-mark-solid-light.svg" width="144" alt="scout solid light"><small>scout-mark-solid-light.svg</small></div>
    <div class="tile ink"><img src="scout-wordmark-mono-light.svg" width="210" alt="scout mono wordmark"><small>scout-wordmark-mono-light.svg</small></div>
  </div>
</section>

<section>
  <h2>Construction</h2>
  <p class="lede">Built on a 256 × 256 grid with rx = 56 outer fillets and nine 36 × 36 (rx = 10) tiles on a 52px pitch (16px gutters). Peak animated drift (+10px, -10px) preserves a 12px inner fillet margin.</p>
  <div class="tile ink" style="padding:18px"><img src="construction.svg" width="840" alt="scout logo construction"></div>
</section>

<section>
  <h2>Clear space, sizes &amp; browser tabs</h2>
  <p class="lede">Keep clear space at least 0.25× mark height. The 3×3 tile module holds crisp visual separation all the way down to 16×16px.</p>
  <div class="grid g2">
    <div class="tile ink"><span class="clear"><img src="scout-mark.svg" width="136" alt=""></span></div>
    <div class="tile ink">
      <div style="display:grid;gap:28px;justify-items:center">
        <div class="sizes">
          <figure><img src="scout-mark.svg" width="96" alt=""><figcaption>96</figcaption></figure>
          <figure><img src="scout-mark.svg" width="48" alt=""><figcaption>48</figcaption></figure>
          <figure><img src="scout-mark.svg" width="24" alt=""><figcaption>24</figcaption></figure>
          <figure><img src="scout-favicon.svg" width="16" alt=""><figcaption>16</figcaption></figure>
        </div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;justify-content:center">
          <div class="btab"><img src="scout-favicon.svg" width="16" height="16" alt=""><span>scout — verification</span></div>
          <div class="btab l"><img src="scout-favicon.svg" width="16" height="16" alt=""><span>scout — verification</span></div>
        </div>
      </div>
    </div>
  </div>
</section>

<section>
  <h2>Colour</h2>
  <p class="lede">Warm drafting paper paired with deep charcoal ink and high-signal orange. Click any swatch to copy its hex code.</p>
  <div class="grid g4">
    <div class="big-sw" data-hex="#ea580c" style="background:#ea580c;color:#fff"><b>Signal Orange</b><code>#ea580c</code></div>
    <div class="big-sw" data-hex="#fb923c" style="background:#fb923c;color:#141312"><b>Sweep Ember</b><code>#fb923c</code></div>
    <div class="big-sw" data-hex="#faf7f2" style="background:#faf7f2;color:#141312"><b>Drafting Paper</b><code>#faf7f2</code></div>
    <div class="big-sw" data-hex="#141312" style="background:#141312;color:#faf7f2"><b>Carbon Ink</b><code>#141312</code></div>
    <div class="big-sw" data-hex="#ded5c7" style="background:#ded5c7;color:#141312"><b>Hairline Rule</b><code>#ded5c7</code></div>
    <div class="big-sw" data-hex="#575049" style="background:#575049;color:#faf7f2"><b>Muted Ink</b><code>#575049</code></div>
    <div class="big-sw" data-hex="#15803d" style="background:#15803d;color:#fff"><b>Invariant Pass</b><code>#15803d</code></div>
    <div class="big-sw" data-hex="#dc2626" style="background:#dc2626;color:#fff"><b>Invariant Fail</b><code>#dc2626</code></div>
  </div>
</section>

<section class="type">
  <h2>Typography</h2>
  <p class="lede">Google Sans Flex for UI copy and headings; Google Sans Mono for layer IDs, finding receipts, and latency metrics.</p>
  <div class="row"><span>Display · 36/1.08</span><div style="font-size:34px;font-weight:600;letter-spacing:-.03em;line-height:1.1">Catch bugs, races &amp; leaks in one sweep.</div></div>
  <div class="row"><span>Body · 15/1.6</span><div style="font-size:15px;color:var(--dim)">Run 19 built-in verification layers across 4 planes — runtime browser, frontier DST/multi-tab, formal Spock/TLA+, static Semguard, and git-diff @mutant.</div></div>
  <div class="row"><span>Mono · 13/1.5</span><div style="font:500 13px/1.5 var(--mono);color:var(--ember)">layers: a11y:wcag:0/3ms  sec:taint:3/6ms  chaos:race:3/2294ms  mutate:diff:1/730ms</div></div>
</section>

<section>
  <h2>Social / OG Card</h2>
  <p class="lede">1200 × 630 vector Open Graph card using the Outlier Grid mark.</p>
  <div class="tile raise" style="padding:18px"><img src="scout-og.svg" alt="scout OG social card" style="border-radius:8px;width:100%"></div>
</section>

<section style="border-bottom:none">
  <h2>Assets</h2>
  <table class="files">
    ${Object.keys(files)
      .map(
        (name) =>
          `<tr><td><a href="${name}" download>${name}</a></td><td style="color:var(--dim)">${name.includes("animated") ? "Animated SVG vector asset (pure CSS translate3d + opacity, reduced-motion safe)" : "SVG vector asset"}</td></tr>`
      )
      .join("\n    ")}
  </table>
</section>
</div>
<div class="toast" id="toast">Copied</div>
<script>
const toast = document.getElementById("toast");
let timer;
for (const el of document.querySelectorAll("[data-hex]")) {
  el.addEventListener("click", () => {
    const hex = el.getAttribute("data-hex");
    if (navigator.clipboard && hex) navigator.clipboard.writeText(hex).catch(() => {});
    toast.textContent = "Copied " + hex;
    toast.classList.add("on");
    clearTimeout(timer);
    timer = setTimeout(() => toast.classList.remove("on"), 1200);
  });
}
</script>
</body>
</html>
`

writeFileSync(path.join(OUT, "index.html"), brandHtml)
console.log(`Generated ${Object.keys(files).length + 1} brand files in client/public/brand/`)
