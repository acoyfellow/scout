import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "..")
const OUT = path.join(ROOT, "client/public/brand")
mkdirSync(OUT, { recursive: true })

const VOID = "#141414"
const SURFACE = "#1e1e1e"
const EINK = "#fbfef9"
const GRAPHITE = "#858585"
const OUTLIER = "#e85d24"
const FONT = "'DM Sans', -apple-system, BlinkMacSystemFont, 'Helvetica Neue', sans-serif"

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
  <rect x="16" y="16" width="224" height="224" rx="56" fill="${VOID}"/>
  <g fill="${EINK}">
${GRID_REST_TILES}
  </g>
  <rect x="162" y="58" width="36" height="36" rx="10" fill="${OUTLIER}"/>
</svg>
`
  }

  if (mode === "animated" || mode === "animated-light") {
    const isLight = mode === "animated-light"
    const bg = isLight ? EINK : VOID
    const tile = isLight ? VOID : EINK
    const strokeBox = isLight ? ' stroke="rgba(20,20,20,0.12)" stroke-width="4"' : ' stroke="rgba(251,254,249,0.12)" stroke-width="4"'
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <style>
    .t {
      animation: scout-scan 4.8s cubic-bezier(0.22, 1, 0.36, 1) infinite both;
    }
    .c2 { animation-delay: 0.16s; }
    .c3 { animation-delay: 0.32s; }
    .o {
      animation: scout-snap 4.8s infinite both;
      will-change: transform;
    }
    @keyframes scout-scan {
      0%, 48% { opacity: 1; }
      54% { opacity: 0.3; }
      62%, 100% { opacity: 1; }
    }
    @keyframes scout-snap {
      0%, 38% {
        transform: translate3d(0, 0, 0);
        animation-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
      }
      48%, 68% {
        transform: translate3d(10px, -10px, 0);
        animation-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
      }
      78%, 100% {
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
  <rect class="o" x="162" y="58" width="36" height="36" rx="10" fill="${OUTLIER}"/>
</svg>
`
  }

  if (mode === "favicon") {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <rect x="2" y="2" width="60" height="60" rx="15" fill="${VOID}"/>
  <g fill="${EINK}">
    <rect x="12" y="12" width="10" height="10" rx="2.5"/>
    <rect x="12" y="27" width="10" height="10" rx="2.5"/>
    <rect x="12" y="42" width="10" height="10" rx="2.5"/>
    <rect x="27" y="12" width="10" height="10" rx="2.5"/>
    <rect x="27" y="27" width="10" height="10" rx="2.5"/>
    <rect x="27" y="42" width="10" height="10" rx="2.5"/>
    <rect x="42" y="27" width="10" height="10" rx="2.5"/>
    <rect x="42" y="42" width="10" height="10" rx="2.5"/>
  </g>
  <rect x="42" y="12" width="10" height="10" rx="2.5" fill="${OUTLIER}"/>
</svg>
`
  }

  if (mode === "bw-dark" || mode === "bw-light") {
    const fg = mode === "bw-dark" ? VOID : EINK
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <rect x="20" y="20" width="216" height="216" rx="52" stroke="${fg}" stroke-width="12"/>
  <g fill="${fg}">
${GRID_REST_TILES}
  </g>
  <rect x="166" y="62" width="28" height="28" rx="7" stroke="${fg}" stroke-width="8"/>
</svg>
`
  }

  const bg = mode === "solid-dark" ? VOID : EINK
  const fg = mode === "solid-dark" ? EINK : VOID
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <rect x="16" y="16" width="224" height="224" rx="56" fill="${bg}"/>
  <g fill="${fg}">
${GRID_REST_TILES}
  </g>
  <rect x="166" y="62" width="28" height="28" rx="7" stroke="${fg}" stroke-width="8"/>
</svg>
`
}

const wordmarkSvg = (color) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 64" fill="none">
  <text x="6" y="47" fill="${color}" font-family="${FONT}" font-size="48" font-weight="400" letter-spacing="-1.6">scout</text>
</svg>
`

const lockupHorizontal = (mode) => {
  const isLight = mode === "light"
  const isMonoDark = mode === "mono-dark"
  const isMonoLight = mode === "mono-light"
  const textFill = isLight || isMonoLight ? EINK : VOID
  const tileBg = isLight || isMonoLight ? EINK : VOID
  const tileFg = isLight || isMonoLight ? VOID : EINK
  const neTile =
    isMonoDark || isMonoLight
      ? `<rect x="44" y="14" width="12" height="12" rx="3" stroke="${tileFg}" stroke-width="2.5"/>`
      : `<rect x="44" y="14" width="12" height="12" rx="3" fill="${OUTLIER}"/>`

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 80" fill="none">
  <g transform="translate(8, 8)">
    <rect width="64" height="64" rx="16" fill="${tileBg}"/>
    <g fill="${tileFg}">
      <rect x="12" y="14" width="12" height="12" rx="3"/>
      <rect x="12" y="29" width="12" height="12" rx="3"/>
      <rect x="12" y="44" width="12" height="12" rx="3"/>
      <rect x="28" y="14" width="12" height="12" rx="3"/>
      <rect x="28" y="29" width="12" height="12" rx="3"/>
      <rect x="28" y="44" width="12" height="12" rx="3"/>
      <rect x="44" y="29" width="12" height="12" rx="3"/>
      <rect x="44" y="44" width="12" height="12" rx="3"/>
    </g>
    ${neTile}
  </g>
  <text x="90" y="54" fill="${textFill}" font-family="${FONT}" font-size="44" font-weight="400" letter-spacing="-1.4">scout</text>
</svg>
`
}

const lockupStacked = (mode) => {
  const isLight = mode === "light"
  const textFill = isLight ? EINK : VOID
  const tileBg = isLight ? EINK : VOID
  const tileFg = isLight ? VOID : EINK
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 220" fill="none">
  <g transform="translate(50, 20)">
    <rect width="120" height="120" rx="30" fill="${tileBg}"/>
    <g fill="${tileFg}">
      <rect x="22" y="22" width="20" height="20" rx="5.5"/>
      <rect x="22" y="50" width="20" height="20" rx="5.5"/>
      <rect x="22" y="78" width="20" height="20" rx="5.5"/>
      <rect x="50" y="22" width="20" height="20" rx="5.5"/>
      <rect x="50" y="50" width="20" height="20" rx="5.5"/>
      <rect x="50" y="78" width="20" height="20" rx="5.5"/>
      <rect x="78" y="50" width="20" height="20" rx="5.5"/>
      <rect x="78" y="78" width="20" height="20" rx="5.5"/>
    </g>
    <rect x="78" y="22" width="20" height="20" rx="5.5" fill="${OUTLIER}"/>
  </g>
  <text x="110" y="186" text-anchor="middle" fill="${textFill}" font-family="${FONT}" font-size="38" font-weight="400" letter-spacing="-1.2">scout</text>
</svg>
`
}

const constructionSvg = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 420" fill="none">
  <rect width="420" height="420" rx="24" fill="${SURFACE}"/>
  <g stroke="rgba(251,254,249,0.08)" stroke-width="1">
    <line x1="82" y1="30" x2="82" y2="390"/>
    <line x1="140" y1="30" x2="140" y2="390"/>
    <line x1="192" y1="30" x2="192" y2="390"/>
    <line x1="244" y1="30" x2="244" y2="390"/>
    <line x1="280" y1="30" x2="280" y2="390"/>
    <line x1="338" y1="30" x2="338" y2="390"/>
    <line x1="30" y1="82" x2="390" y2="82"/>
    <line x1="30" y1="140" x2="390" y2="140"/>
    <line x1="30" y1="192" x2="390" y2="192"/>
    <line x1="30" y1="244" x2="390" y2="244"/>
    <line x1="30" y1="280" x2="390" y2="280"/>
    <line x1="30" y1="338" x2="390" y2="338"/>
  </g>
  <rect x="82" y="82" width="256" height="256" rx="56" stroke="rgba(251,254,249,0.28)" stroke-dasharray="6 6" stroke-width="1.5"/>
  <g transform="translate(82, 82)">
    <rect x="16" y="16" width="224" height="224" rx="56" fill="${VOID}" stroke="rgba(251,254,249,0.16)" stroke-width="1.5"/>
    <g fill="${EINK}">
${GRID_REST_TILES}
    </g>
    <rect x="162" y="58" width="36" height="36" rx="10" fill="${OUTLIER}" opacity="0.28"/>
    <rect x="172" y="48" width="36" height="36" rx="10" fill="${OUTLIER}"/>
    <line x1="180" y1="76" x2="190" y2="66" stroke="${EINK}" stroke-width="1.5" stroke-dasharray="3 3"/>
  </g>
  <text x="210" y="384" text-anchor="middle" fill="${GRAPHITE}" font-family="${FONT}" font-size="12" font-weight="400">3×3 grid · 36px tiles · 16px gutter · NE outlier +10px / -10px</text>
</svg>
`

const ogSvg = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 630" fill="none">
  <rect width="1200" height="630" fill="${VOID}"/>
  <g transform="translate(96, 175)">
    <rect width="248" height="248" rx="60" fill="${SURFACE}" stroke="rgba(251,254,249,0.12)" stroke-width="2"/>
    <g transform="translate(12, 12) scale(0.875)" fill="${EINK}">
${GRID_REST_TILES}
    </g>
    <rect x="164" y="54" width="32" height="32" rx="9" fill="${OUTLIER}"/>
  </g>
  <rect x="404" y="182" width="166" height="34" rx="17" fill="rgba(116,116,116,0.30)"/>
  <text x="487" y="204" text-anchor="middle" fill="${EINK}" font-family="${FONT}" font-size="14" font-weight="400">Verification Engine</text>
  <text x="404" y="294" fill="${EINK}" font-family="${FONT}" font-size="68" font-weight="400" letter-spacing="-2">scout</text>
  <text x="404" y="352" fill="${GRAPHITE}" font-family="${FONT}" font-size="28" font-weight="400">The bugs your tests click past.</text>
  <text x="404" y="408" fill="${EINK}" font-family="${FONT}" font-size="20" font-weight="400" opacity="0.65">scout.customer0.dev</text>
</svg>
`

const brandHtml = () => `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>scout — Brand &amp; Style System</title>
  <link rel="icon" type="image/svg+xml" href="/brand/scout-favicon.svg" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:ital,opsz,wght@0,9..40,400;0,9..40,500;1,9..40,400&display=swap" rel="stylesheet" />
  <style>
    :root {
      color-scheme: dark;
      --void: ${VOID};
      --black: #000000;
      --surface: ${SURFACE};
      --surface-hi: #2b2b2b;
      --glass: rgba(116, 116, 116, 0.30);
      --eink: ${EINK};
      --graphite: #a3a3a3;
      --line: rgba(251, 254, 249, 0.14);
      --line-light: rgba(20, 20, 20, 0.14);
      --outlier: ${OUTLIER};
      --nav-bg: rgba(20, 20, 20, 0.84);
      --page-bg: ${VOID};
      --page-ink: ${EINK};
      --alt-bg: ${EINK};
      --alt-ink: ${VOID};
      --alt-muted: #525252;
    }
    @media (prefers-color-scheme: light) {
      :root:not([data-theme="dark"]) {
        color-scheme: light;
        --page-bg: ${EINK};
        --page-ink: ${VOID};
        --surface: #f2f4ef;
        --graphite: #525252;
        --glass: rgba(20, 20, 20, 0.08);
        --line: rgba(20, 20, 20, 0.14);
        --nav-bg: rgba(251, 254, 249, 0.86);
        --alt-bg: ${VOID};
        --alt-ink: ${EINK};
        --alt-muted: #a3a3a3;
      }
    }
    :root[data-theme="light"] {
      color-scheme: light;
      --page-bg: ${EINK};
      --page-ink: ${VOID};
      --surface: #f2f4ef;
      --graphite: #525252;
      --glass: rgba(20, 20, 20, 0.08);
      --line: rgba(20, 20, 20, 0.14);
      --nav-bg: rgba(251, 254, 249, 0.86);
      --alt-bg: ${VOID};
      --alt-ink: ${EINK};
      --alt-muted: #a3a3a3;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html { background: var(--page-bg); color: var(--page-ink); scroll-behavior: smooth; }
    body {
      font-family: ${FONT};
      font-weight: 400;
      font-size: 16px;
      line-height: 1.45;
      font-variant-numeric: tabular-nums;
      -webkit-font-smoothing: antialiased;
      background: var(--page-bg);
      color: var(--page-ink);
    }
    a { color: inherit; text-decoration: none; }

    .nav-wrap {
      position: sticky;
      top: 20px;
      z-index: 40;
      padding: 0 24px;
    }
    .nav-pill {
      max-width: 1120px;
      width: 100%;
      margin: 0 auto;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      background: var(--nav-bg);
      backdrop-filter: blur(18px);
      -webkit-backdrop-filter: blur(18px);
      border: 1px solid var(--line);
      border-radius: 9999px;
      padding: 10px 18px 10px 14px;
    }
    .nav-brand { display: inline-flex; align-items: center; gap: 10px; font-size: 15px; font-weight: 500; letter-spacing: -0.02em; }
    .nav-links { display: flex; align-items: center; gap: 16px; font-size: 14px; color: var(--graphite); }
    .nav-links a:hover { color: var(--page-ink); }
    .nav-cta {
      background: var(--page-ink);
      color: var(--page-bg);
      border-radius: 9999px;
      padding: 6px 14px;
      font-size: 13px;
      font-weight: 500;
      border: 0;
      cursor: pointer;
      font-family: inherit;
    }

    .band-dark { background: var(--page-bg); color: var(--page-ink); padding: 104px 24px; }
    .band-eink { background: var(--alt-bg); color: var(--alt-ink); padding: 104px 24px; }
    .container { max-width: 1120px; margin: 0 auto; }

    .pill {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      border-radius: 9999px;
      padding: 6px 14px;
      font-size: 13px;
      line-height: 1;
      background: var(--glass);
      color: var(--page-ink);
    }
    .band-eink .pill {
      background: rgba(116, 116, 116, 0.22);
      color: var(--alt-ink);
    }

    h1 {
      margin-top: 24px;
      font-size: clamp(42px, 6.2vw, 68px);
      font-weight: 400;
      line-height: 1.06;
      letter-spacing: -0.03em;
      max-width: 14ch;
    }
    h2 {
      margin-top: 18px;
      font-size: clamp(28px, 3.6vw, 42px);
      font-weight: 400;
      line-height: 1.12;
      letter-spacing: -0.025em;
    }
    .lede {
      margin-top: 20px;
      font-size: 18px;
      line-height: 1.5;
      color: var(--graphite);
      max-width: 56ch;
    }
    .band-eink .lede { color: var(--alt-muted); }

    .hero-grid {
      display: grid;
      grid-template-columns: minmax(0, 1.2fr) minmax(0, 0.8fr);
      gap: 48px;
      align-items: center;
    }
    @media (max-width: 820px) { .hero-grid { grid-template-columns: 1fr; } }

    .hero-stage {
      aspect-ratio: 1 / 1;
      border-radius: 28px;
      background: var(--black);
      border: 1px solid var(--line);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 20px;
      padding: 36px;
    }
    .hero-stage img { width: 176px; height: 176px; }
    .hero-stage span { font-size: 13px; color: #a3a3a3; }

    .rules-row {
      margin-top: 48px;
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px;
    }
    @media (max-width: 760px) { .rules-row { grid-template-columns: 1fr; } }
    .rule-card {
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 24px;
      padding: 28px;
    }
    .rule-num { font-size: 13px; color: var(--graphite); }
    .rule-title { margin-top: 12px; font-size: 20px; font-weight: 400; letter-spacing: -0.02em; }
    .rule-body { margin-top: 10px; font-size: 15px; color: var(--graphite); line-height: 1.5; }

    .swatch-grid {
      margin-top: 44px;
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      gap: 16px;
    }
    @media (max-width: 900px) { .swatch-grid { grid-template-columns: repeat(2, 1fr); } }
    .swatch {
      border-radius: 24px;
      overflow: hidden;
      border: 1px solid var(--line-light);
      background: #ffffff;
    }
    .swatch-chip { height: 140px; }
    .swatch-meta { padding: 18px; }
    .swatch-name { font-size: 16px; font-weight: 500; color: var(--void); }
    .swatch-hex { margin-top: 4px; font-size: 13px; color: #5c5c5c; }
    .swatch-role { margin-top: 10px; font-size: 13px; color: #757575; line-height: 1.4; }

    .type-spec {
      margin-top: 44px;
      border-top: 1px solid var(--line);
    }
    .type-row {
      display: grid;
      grid-template-columns: 180px minmax(0, 1fr) 150px;
      gap: 24px;
      align-items: baseline;
      padding: 28px 0;
      border-bottom: 1px solid var(--line);
    }
    @media (max-width: 760px) { .type-row { grid-template-columns: 1fr; gap: 8px; } }
    .type-label { font-size: 13px; color: var(--graphite); }
    .type-meta { font-size: 13px; color: var(--graphite); text-align: right; }
    @media (max-width: 760px) { .type-meta { text-align: left; } }

    .mark-grid {
      margin-top: 44px;
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 16px;
    }
    @media (max-width: 820px) { .mark-grid { grid-template-columns: 1fr; } }
    .mark-tile {
      border-radius: 24px;
      padding: 32px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      gap: 24px;
      min-height: 250px;
      border: 1px solid var(--line-light);
    }
    .mark-tile.dark { background: var(--void); color: var(--eink); border-color: var(--line); }
    .mark-tile.light { background: #ffffff; color: var(--void); }
    .mark-tile img { max-height: 104px; max-width: 100%; }
    .mark-cap { width: 100%; display: flex; justify-content: space-between; font-size: 13px; }
    .mark-tile.dark .mark-cap { color: #a3a3a3; }
    .mark-tile.light .mark-cap { color: #525252; }

    .ui-showcase {
      margin-top: 44px;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 16px;
    }
    @media (max-width: 820px) { .ui-showcase { grid-template-columns: 1fr; } }
    .ui-box {
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 24px;
      padding: 32px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .btn-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .btn-primary {
      background: var(--page-ink);
      color: var(--page-bg);
      border-radius: 9999px;
      padding: 10px 20px;
      font-size: 14px;
      font-weight: 500;
    }
    .btn-glass {
      background: var(--glass);
      color: var(--page-ink);
      border-radius: 9999px;
      padding: 10px 20px;
      font-size: 14px;
    }
    .btn-outlier {
      background: #c2410c;
      color: var(--eink);
      border-radius: 9999px;
      padding: 10px 20px;
      font-size: 14px;
      font-weight: 500;
    }

    .footer {
      border-top: 1px solid var(--line);
      padding: 40px 24px;
      text-align: center;
      font-size: 14px;
      color: var(--graphite);
    }
  </style>
  <script>(() => { try { const s = localStorage.getItem("scout-theme"); if (s === "light" || s === "dark") document.documentElement.setAttribute("data-theme", s); } catch {} })();</script>
</head>
<body>
  <div class="nav-wrap">
    <nav class="nav-pill" aria-label="Brand navigation">
      <a href="/" class="nav-brand">
        <img src="/brand/scout-mark-animated.svg" alt="scout mark" width="26" height="26" />
        <span>scout</span>
      </a>
      <div class="nav-links">
        <a href="#colors">Colors</a>
        <a href="#type">Typography</a>
        <a href="#mark">Mark</a>
        <a href="/docs">Docs</a>
        <a href="/SKILL.md">SKILL.md</a>
        <a href="https://github.com/acoyfellow/scout" target="_blank" rel="noreferrer" aria-label="GitHub" title="GitHub" style="display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:9999px">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"/></svg>
        </a>
        <button type="button" id="brand-theme" aria-label="Toggle color theme" title="Toggle color theme" style="background:transparent;color:inherit;border:0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:9999px"></button>
      </div>
    </nav>
  </div>

  <section class="band-dark">
    <div class="container">
      <div class="hero-grid">
        <div>
          <span class="pill">Brand System · v2</span>
          <h1>Brand &amp; style system.</h1>
          <p class="lede">
            One typeface, light and dark monochrome grounds, and a single vermilion accent reserved for the logo outlier and real defects.
          </p>
        </div>
        <div class="hero-stage">
          <img src="/brand/scout-mark-animated.svg" alt="Scout Outlier Grid animated mark" />
          <span>Outlier Grid · 3×3 · NE +10px / -10px</span>
        </div>
      </div>

      <div class="rules-row">
        <div class="rule-card">
          <div class="rule-num">01 · Typeface</div>
          <div class="rule-title">One family. Never mix.</div>
          <div class="rule-body">DM Sans in Regular (400) and Medium (500) only. No serif pairings, no separate mono headers, no heavy bold weights.</div>
        </div>
        <div class="rule-card">
          <div class="rule-num">02 · Color Ratio</div>
          <div class="rule-title">99% monochrome. 1% outlier.</div>
          <div class="rule-body">Anodized carbon (#141414) and e-ink paper (#fbfef9) carry the entire product. Optical Vermilion (#e85d24) marks only the NE tile and real faults.</div>
        </div>
        <div class="rule-card">
          <div class="rule-num">03 · Motion &amp; Video</div>
          <div class="rule-title">Stillness before impact.</div>
          <div class="rule-body">Film, UI, and reports share this exact palette, single typeface, and cubic-bezier(0.22, 1, 0.36, 1) settle curve.</div>
        </div>
      </div>
    </div>
  </section>

  <section id="colors" class="band-eink">
    <div class="container">
      <span class="pill">Color System</span>
      <h2>Anodized carbon meets e-ink paper.</h2>
      <p class="lede">Five tokens cover the entire surface, report, docs, and film system. No warm beige gradients, no rainbow status palettes.</p>

      <div class="swatch-grid">
        <div class="swatch">
          <div class="swatch-chip" style="background:#141414"></div>
          <div class="swatch-meta">
            <div class="swatch-name">Void</div>
            <div class="swatch-hex">#141414 · 75%</div>
            <div class="swatch-role">Primary app ground, video canvas, dark sections.</div>
          </div>
        </div>
        <div class="swatch">
          <div class="swatch-chip" style="background:#1e1e1e"></div>
          <div class="swatch-meta">
            <div class="swatch-name">Surface</div>
            <div class="swatch-hex">#1e1e1e · 10%</div>
            <div class="swatch-role">Hardware panels, report cards, elevated modules.</div>
          </div>
        </div>
        <div class="swatch">
          <div class="swatch-chip" style="background:#fbfef9; border-bottom:1px solid rgba(20,20,20,0.08)"></div>
          <div class="swatch-meta">
            <div class="swatch-name">E-Ink Paper</div>
            <div class="swatch-hex">#fbfef9 · 10%</div>
            <div class="swatch-role">Primary text on dark, primary pill CTAs, light bands.</div>
          </div>
        </div>
        <div class="swatch">
          <div class="swatch-chip" style="background:#858585"></div>
          <div class="swatch-meta">
            <div class="swatch-name">Graphite</div>
            <div class="swatch-hex">#858585 · 4%</div>
            <div class="swatch-role">Secondary labels, timestamps, muted metadata.</div>
          </div>
        </div>
        <div class="swatch">
          <div class="swatch-chip" style="background:#e85d24"></div>
          <div class="swatch-meta">
            <div class="swatch-name">Outlier</div>
            <div class="swatch-hex">#e85d24 · 1%</div>
            <div class="swatch-role">The NE logo tile and genuine runtime faults only.</div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <section id="type" class="band-dark">
    <div class="container">
      <span class="pill">Typography · Strict Single-Family</span>
      <h2>DM Sans. Regular 400 and Medium 500 only.</h2>
      <p class="lede">Every headline, paragraph, metric, URL, and video frame is set in DM Sans with tabular numerals. Mixing typefaces breaks the hardware stillness.</p>

      <div class="type-spec">
        <div class="type-row">
          <div class="type-label">Display</div>
          <div style="font-size:60px;line-height:1.06;letter-spacing:-0.03em;font-weight:400">Runs a real browser.</div>
          <div class="type-meta">60px / 1.06 / 400</div>
        </div>
        <div class="type-row">
          <div class="type-label">Section</div>
          <div style="font-size:36px;line-height:1.12;letter-spacing:-0.025em;font-weight:400">Eight passive layers, one receipt.</div>
          <div class="type-meta">36px / 1.12 / 400</div>
        </div>
        <div class="type-row">
          <div class="type-label">Subhead</div>
          <div style="font-size:20px;line-height:1.35;letter-spacing:-0.015em;font-weight:400">scout.customer0.dev/r/coey.dev</div>
          <div class="type-meta">20px / 1.35 / 400</div>
        </div>
        <div class="type-row">
          <div class="type-label">Body</div>
          <div style="font-size:16px;line-height:1.5;color:var(--graphite)">One Cloudflare Worker runs Browser Rendering, caches the receipt in R2, and reports every measured layer without installing anything locally.</div>
          <div class="type-meta">16px / 1.50 / 400</div>
        </div>
        <div class="type-row">
          <div class="type-label">Pill &amp; Telemetry</div>
          <div style="font-size:14px;line-height:1.2;font-weight:500">100 / 100 · 0KB unused · 0/sec idle · 17 requests</div>
          <div class="type-meta">14px / 1.20 / 500</div>
        </div>
      </div>
    </div>
  </section>

  <section id="mark" class="band-eink">
    <div class="container">
      <span class="pill">The Mark · Outlier Grid</span>
      <h2>Eight steady tiles. One that moved.</h2>
      <p class="lede">The 3×3 Outlier Grid is the sole preserved mark. On dark surfaces, eight tiles sit in e-ink paper white while the NE tile steps out in Optical Vermilion.</p>

      <div class="mark-grid">
        <div class="mark-tile dark">
          <img src="/brand/scout-mark.svg" alt="Color mark on dark" />
          <div class="mark-cap"><span>Primary Mark</span><a href="/brand/scout-mark.svg">SVG</a></div>
        </div>
        <div class="mark-tile dark">
          <img src="/brand/scout-mark-animated.svg" alt="Animated mark on dark" />
          <div class="mark-cap"><span>Animated Dark</span><a href="/brand/scout-mark-animated.svg">SVG</a></div>
        </div>
        <div class="mark-tile light">
          <img src="/brand/scout-mark-animated-light.svg" alt="Animated mark on light" />
          <div class="mark-cap"><span>Animated E-Ink</span><a href="/brand/scout-mark-animated-light.svg">SVG</a></div>
        </div>
        <div class="mark-tile dark">
          <img src="/brand/scout-lockup-light.svg" alt="Horizontal lockup light" />
          <div class="mark-cap"><span>Horizontal Light</span><a href="/brand/scout-lockup-light.svg">SVG</a></div>
        </div>
        <div class="mark-tile light">
          <img src="/brand/scout-lockup-dark.svg" alt="Horizontal lockup dark" />
          <div class="mark-cap"><span>Horizontal Dark</span><a href="/brand/scout-lockup-dark.svg">SVG</a></div>
        </div>
        <div class="mark-tile dark">
          <img src="/brand/construction.svg" alt="Construction grid" />
          <div class="mark-cap"><span>Construction Grid</span><a href="/brand/construction.svg">SVG</a></div>
        </div>
      </div>
    </div>
  </section>

  <section id="ui" class="band-dark">
    <div class="container">
      <span class="pill">Surfaces &amp; Controls</span>
      <h2>Pills and 24px hardware bezels.</h2>
      <p class="lede">Interactive controls are always full pills. Containers use 24px radii with 1px hairlines and zero drop shadows.</p>

      <div class="ui-showcase">
        <div class="ui-box">
          <span class="pill" style="align-self:flex-start">Actions</span>
          <div class="btn-row">
            <span class="btn-primary">Scan URL</span>
            <span class="btn-glass">Read docs</span>
            <span class="btn-outlier">1 fault found</span>
          </div>
          <p style="font-size:14px;color:var(--graphite)">Primary actions invert to E-Ink Paper (#fbfef9). Secondary controls sit in translucent glass (#747474 at 30%). Outlier Vermilion is reserved strictly for active defects.</p>
        </div>
        <div class="ui-box">
          <span class="pill" style="align-self:flex-start">Open Graph &amp; Video Frame</span>
          <img src="/brand/scout-og.svg" alt="Scout Open Graph card" style="width:100%;border-radius:14px;border:1px solid var(--line)" />
        </div>
      </div>
    </div>
  </section>

  <footer class="footer">
    scout.customer0.dev · Brand &amp; Style System v2 · DM Sans + Void #141414 + E-Ink #fbfef9 + Outlier #e85d24 · WCAG AA/AAA Light &amp; Dark
  </footer>
  <script>
    (() => {
      const btn = document.getElementById("brand-theme");
      const cur = () => {
        const a = document.documentElement.getAttribute("data-theme");
        if (a === "light" || a === "dark") return a;
        return window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
      };
      const sunSvg = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';
      const moonSvg = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"/></svg>';
      const sync = () => { btn.innerHTML = cur() === "dark" ? sunSvg : moonSvg; };
      sync();
      btn.addEventListener("click", () => {
        const next = cur() === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        try { localStorage.setItem("scout-theme", next); } catch {}
        sync();
      });
    })();
  </script>
</body>
</html>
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
  "scout-wordmark-dark.svg": wordmarkSvg(VOID),
  "scout-wordmark-light.svg": wordmarkSvg(EINK),
  "scout-lockup-dark.svg": lockupHorizontal("dark"),
  "scout-lockup-light.svg": lockupHorizontal("light"),
  "scout-lockup-mono-dark.svg": lockupHorizontal("mono-dark"),
  "scout-lockup-mono-light.svg": lockupHorizontal("mono-light"),
  "scout-stacked-dark.svg": lockupStacked("dark"),
  "scout-stacked-light.svg": lockupStacked("light"),
  "construction.svg": constructionSvg(),
  "scout-og.svg": ogSvg(),
  "index.html": brandHtml()
}

for (const [name, content] of Object.entries(files)) {
  writeFileSync(path.join(OUT, name), content)
}

console.log(`Generated ${Object.keys(files).length} Sol-inspired brand files in client/public/brand/`)
