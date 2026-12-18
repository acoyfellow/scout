# scout

**Agent-first, 4-plane verification engine for web apps, PR previews, and coding-agent loops.**

One browser boot runs pluggable verification layers across **4 planes** — **Runtime Browser (16 layers)**, **Frontier (4 layers)**, **Formal (`spock` / WASM TLA+)**, **Static (`semguard` + anti-jank perf-UI rules)**, and **Mutation (`@mutant` on git diffs)** — ranks findings by impact, writes per-finding receipts to `.scout/findings/`, re-checks any single fix in **~2 seconds**, and turns fixed runtime bugs into permanent **1ms** static guards.

- **Live interactive playground:** https://scout.customer0.dev/
- **State-machine abomination target:** https://scout.customer0.dev/abomination (`?chaos=1` for planted bugs)
- **Docs:** https://scout.customer0.dev/docs
- **Agent skill:** https://scout.customer0.dev/SKILL.md
- **Machine-readable overview:** https://scout.customer0.dev/llms.txt

---

For a local, single-use native mutation verification run, see the [Cloudterm width preview](scripts/width-preview/README.md).

## Quick Start (Zero Install)

```bash
# Default fast sweep on any live URL (zero code changes via --inject)
npx github:acoyfellow/scout sweep https://your-app.example.com --inject --agent

# Re-check one finding in ~2s using its saved receipt
npx github:acoyfellow/scout verify <finding-id>

# Deep sweep across all 23 built-in layers
npx github:acoyfellow/scout sweep https://your-app.example.com --inject --pack deep --agent

# Alternating A/B/B/A regression check with host-contention noise filtering
npx github:acoyfellow/scout ab https://prod.example.com https://pr-42.preview.example.com --pairs 2 --pack perf

# Prove Scout is sensitive (not blind) on your real app via seeded DOM/CDP faults
npx github:acoyfellow/scout selftest https://your-app.example.com --inject

# Differential PR preview vs prod (2x prod auto-masking; blames only new regressions)
npx github:acoyfellow/scout diff-live https://prod.example.com https://pr-42.preview.example.com --inject

# Self-ratcheting guard: admit permanent 1ms guard only if before=FAIL & after=PASS
npx github:acoyfellow/scout ratchet <finding-id> --before before.ts --after after.ts
```

## Connect an Agent (MCP / Skill)

Add Scout as a zero-dependency stdio MCP server (`scout_sweep`, `scout_verify`, `scout_bench`, `scout_hunt`):

```json
{
  "mcpServers": {
    "scout": {
      "command": "npx",
      "args": ["-y", "github:acoyfellow/scout", "mcp"]
    }
  }
}
```

Or install the drop-in skill:

```bash
curl -fsSL https://scout.customer0.dev/SKILL.md -o .agents/skills/scout/SKILL.md
```

---

## Layer Packs

Select packs with `--pack <name>` or individual layers with `--layers id1,id2`:

| Pack | Layers |
|---|---|
| `fast` *(default)* | `cdp:coverage`, `net:hygiene`, `ui:matrix`, `a11y:wcag`, `sec:hygiene`, `spec:spock`, `static:semguard` |
| `deep` / `all` | All **23** built-in layers |
| `perf` | `cdp:coverage`, `net:hygiene`, `perf:frames`, `perf:inp`, `perf:boot`, `perf:renders`, `perf:trace`, `perf:wire` |
| `bugs` | `ui:matrix`, `a11y:wcag`, `sec:hygiene`, `sec:taint`, `agent:webmcp`, `mem:leaks`, `chaos:stream`, `chaos:race`, `state:roundtrip`, `meta:symmetry`, `dst:clock`, `sync:tabs`, `spec:spock`, `static:semguard`, `mutate:diff` |
| `a11y` | `ui:matrix`, `a11y:wcag` |
| `chaos` | `chaos:race`, `chaos:stream` |
| `agent` | `sec:taint`, `agent:webmcp` |
| `frontier` | `state:roundtrip`, `meta:symmetry`, `dst:clock`, `sync:tabs` |
| `mutate` | `mutate:diff` |

---

## Built-in Layers (23)

### 0a. `perf:trace` — Long-Animation-Frame Forced Reflow & Script Blame
- **Plane:** Runtime browser · **Packs:** `perf`, `deep`
- **Catches:** Synchronous forced style/layout reflows (`>=24ms`) and blocking Long Animation Frames (`>=140ms`) attributed to exact script/package/function (`nm:*` vs app file).
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --layers perf:trace --agent`

### 0b. `perf:wire` — Bidirectional WebSocket, SSE & POST Wire Budget
- **Plane:** Runtime browser · **Packs:** `perf`, `deep`
- **Catches:** Realtime WS/SSE idle chatter storms (`>=20 frames/s` or `>=120 KB/s`) and oversized single WS/SSE/POST frames (`>=256KB`).
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --layers perf:wire --agent`

### 0c. `perf:boot` — Cold-Boot Script Parse & Eval Waterfall
- **Plane:** Runtime browser · **Packs:** `perf`, `deep`
- **Catches:** Single scripts blocking the main thread `>=80ms` during cold boot (eager heavy imports).
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --layers perf:boot --agent`

### 0d. `perf:renders` — Active Input Commit-Storm & Wasted Re-Renders
- **Plane:** Runtime browser · **Packs:** `perf`, `deep`
- **Catches:** Wasted React fiber re-renders (via `__REACT_DEVTOOLS_GLOBAL_HOOK__`) and framework-agnostic DOM fan-out storms (`>=160` mutated nodes per keystroke).
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --layers perf:renders --agent`

### 1. `cdp:coverage` — Unused JS & CSS Byte Audit
- **Plane:** Runtime browser · **Packs:** `fast`, `perf`, `deep`
- **How it works:** Uses CDP `Profiler.startPreciseCoverage` and `CSS.startRuleUsageTracking` to measure unused transferred bytes per bundle.
- **Why it's agent-safe:** Normalizes content-hashed filenames (`index-a1b2c3.js` → `index.js`) so `scout verify` tracks the same bundle across rebuilds.
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --layers cdp:coverage --agent`

### 2. `net:hygiene` — Compression, Duplicate Fetches & Cold-Boot Waste
- **Plane:** Runtime browser · **Packs:** `fast`, `perf`, `deep`
- **Catches:** Uncompressed large JS/CSS/JSON responses, duplicate identical cold-boot fetches, missing cache headers on immutable assets, and eager cold-boot iframes.
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --layers net:hygiene --agent`

### 3. `ui:matrix` — Desktop/Mobile Overflow, Tab Traps & Menu Layout Shifts
- **Plane:** Runtime browser · **Packs:** `fast`, `bugs`, `a11y`, `deep`
- **Catches:** Horizontal overflow at `1280×900` and `390×844`, keyboard `Tab` focus traps, horizontal button/tab bars that wrap or jump (`>=8px` Y or `>=24px` X) when clicked, and uncaught console/page errors.
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --layers ui:matrix --agent`

### 4. `a11y:wcag` — Zero-Dependency WCAG 2.2 AA Audit
- **Plane:** Runtime browser · **Packs:** `fast`, `bugs`, `a11y`, `deep`
- **Catches (`5–40ms`):** Missing `alt` on visible `<img>` (1.1.1), unnamed buttons/links/tabs (4.1.2), unlabeled form inputs (1.3.1), missing `<html lang>` (3.1.1), missing `<title>` (2.4.2), missing `<main>` landmark (1.3.1), skipped heading levels (1.3.1), duplicate DOM `id`s (4.1.1), undersized touch targets `<24×24px` (2.5.8, excluding inline paragraph links), and gradient-aware color contrast `<4.5:1` normal / `<3:1` large (1.4.3).
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --pack a11y --agent`

### 5. `sec:hygiene` — CSP Directives, Mixed Content & Leaked Secrets
- **Plane:** Runtime browser · **Packs:** `fast`, `bugs`, `deep`
- **Catches:** Deprecated/unrecognized CSP directives (`navigate-to`, `plugin-types`, `block-all-mixed-content`), mixed insecure HTTP subresources on HTTPS pages, `javascript:` href links, and JWT/API keys exposed in `window.location` or `localStorage`.
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --layers sec:hygiene --agent`

### 6. `sec:taint` — DOM-XSS & Agent Prompt-Injection Canary Taint
- **Plane:** Runtime browser · **Packs:** `agent`, `bugs`, `deep`
- **Catches:** Seeds deterministic canary `SCOUT_TAINT_9F3A` into inputs and hooks `innerHTML`/`insertAdjacentHTML` sinks plus hidden agent-readable channels. Flags `CRITICAL` DOM-XSS flows and `HIGH` prompt-injection flows into human-invisible / agent-read channels (`aria-label`, `alt`, `title`, `[hidden]`, `display:none`, `opacity:0`, `font-size:0`).
- **False-positive guardrail:** Never flags static framework `innerHTML` writes — fires only when the seeded canary arrives at a sink.
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --layers sec:taint --agent`

### 7. `agent:webmcp` — WebMCP Contract, Drift & Tool-Poisoning Detector
- **Plane:** Runtime browser · **Packs:** `agent`, `bugs`, `deep`
- **Catches:** Inspects `navigator.modelContext` (native or shim). Flags `CRITICAL` tool-poisoning rug-pulls (tool description/schema SHA-256 mutated between registration and runtime), `HIGH` destructive/financial tools lacking `confirm`/`dryRun` or `annotations.destructiveHint`, `HIGH` form-vs-tool required schema drift, and empty descriptions.
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --pack agent --agent`

### 8. `perf:frames` — 60fps Scroll Frame Pacing
- **Plane:** Runtime browser · **Packs:** `perf`, `deep`
- **Catches:** Main-thread scroll jank during real wheel scrolling (`p50`, `p95`, `max` frame delta and dropped `<30fps` frames).
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --layers perf:frames --agent`

### 9. `perf:inp` — Click-to-Paint Interaction Latency
- **Plane:** Runtime browser · **Packs:** `perf`, `deep`
- **Catches:** Real click/type-to-double-`rAF` paint latency on visible controls, naming the exact slow selector.
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --layers perf:inp --agent`

### 10. `mem:leaks` — Idle DOM Mutation Storms & Post-GC Leaks
- **Plane:** Runtime browser · **Packs:** `bugs`, `deep`
- **Catches:** Pre-click true-idle DOM mutation storms (`>120 mut/s` with zero user input) with exact element+attribute culprit attribution (e.g. `84x attr:x on rect`), plus a warmup + 3-cycle post-GC DOM/listener/heap growth detector via CDP `HeapProfiler.collectGarbage`.
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --layers mem:leaks --agent`

### 11. `chaos:stream` — Offline & Reconnect Recovery
- **Plane:** Runtime browser · **Packs:** `chaos`, `bugs`, `deep`
- **Catches:** Uncaught runtime errors or broken UI recovery when CDP drops and restores network connectivity mid-session.
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --layers chaos:stream --agent`

### 12. `chaos:race` — Double-Submit, Out-of-Order Responses & 500 Spinners
- **Plane:** Runtime browser · **Packs:** `chaos`, `bugs`, `deep`
- **Catches (via CDP `Fetch.requestPaused`):**
  - `double_submit`: delays first non-GET mutation `450ms` + double-clicks submit → flags `>=2` concurrent POST/PUT/DELETE requests.
  - `out_of_order_race`: holds filter request #1 until request #2 settles, then releases #1 → flags stale DOM overwrite.
  - `unhandled_5xx`: fulfills submit with HTTP `500` → flags uncaught rejections or stuck `aria-busy`/spinner states with no `role="alert"` recovery.
- **Run:** `npx github:acoyfellow/scout sweep <url> --inject --pack chaos --agent`

### 13. `spec:spock` — Formal State-Machine Trace Verification
- **Plane:** Formal · **Packs:** `fast`, `bugs`, `deep` *(0ms no-op without `--spock`)*
- **Catches:** Spec invariant failures (`spock check --json`) and live UI-to-spec trace divergences (`spock trace - --json`, ~130ms), with custom state/action mappers via `--spock-map`.
- **Run:** `npx github:acoyfellow/scout sweep <url> --layers spec:spock --spock model.spock --spock-map map.mjs --agent`

### 14. `static:semguard` — Static AST & Datalog Rule Checks
- **Plane:** Static · **Packs:** `fast`, `bugs`, `deep` *(0ms no-op without `--semguard`)*
- **Catches:** Unbaselined `semguard check --no-server --format json` violations ranked alongside live findings.
- **Run:** `npx github:acoyfellow/scout sweep <url> --layers static:semguard --semguard . --agent`

### 15. `mutate:diff` — Git-Diff Mutation Testing via `@mutant`
- **Plane:** Mutation · **Packs:** `mutate`, `bugs`, `deep` *(0ms no-op without `--mutate`)*
- **Catches:** Surviving operator mutations (`<` → `<=`, `&&` → `||`, `return true` → `return false`, `===` → `!==`) strictly on git-changed non-test `.ts`/`.tsx` hunks via `mutant run --line-range S-E`, cached in `.scout/cache/mutants/` (hard budget: 25 mutants).
- **Fast single-mutant verify:** `scout verify <id>` re-runs only that one line and operator in **~300ms** (no browser boot). Fixed = killed.
- **Run:** `npx github:acoyfellow/scout sweep <url> --layers mutate:diff --mutate . --mutate-test "npx vitest related --run" --agent`

---

## Meta-Verification Commands

### `scout selftest <url>` — Prove Layers Aren't Blind
Seeds deterministic DOM/CDP faults (`a11y:wcag`, `ui:matrix`, `sec:hygiene`, `mem:leaks`) directly into your live target page in one browser boot and prints a per-layer `SENSITIVE` / `BLIND` matrix.

### `scout diff-live <prod-url> <preview-url>` — Zero-Noise PR Diff
Sweeps production **twice** to auto-mask pre-existing and flaky findings, sweeps the PR preview once, and fails **only** on brand-new regressions or newly failing HTTP endpoints (also listing issues your PR resolved vs prod).

### `scout ratchet <finding-id> --before <path> --after <path>` — Self-Ratcheting Loop
Synthesizes a permanent static guard or Spock invariant from a runtime finding receipt and enforces a mechanical admission gate: **admitted into `.scout/layers/ratchet.mjs` ONLY if it fails on `--before` and passes on `--after`**. Every subsequent `scout sweep` auto-loads `ratchet:guards` (~1ms).

---

## Custom Project Layers

Drop any `.mjs` file exporting a `ScoutLayer` into `.scout/layers/`:

```js
export default {
  id: "app:no-stale-banner",
  kind: "bug",
  needs: ["dom"],
  async run(ctx) {
    const text = await ctx.page.locator("[data-error-banner]").textContent().catch(() => "")
    if (!text) return []
    return [{
      id: "f_banner_01",
      layer: "app:no-stale-banner",
      kind: "bug",
      severity: "high",
      confidence: 0.99,
      impactScore: 100,
      title: "Unexpected error banner on cold load",
      attribution: "[data-error-banner]",
      detail: text.trim()
    }]
  }
}
```

## Authenticated Previews (Never Put Secrets in argv)

```bash
# Cloudflare Access token via env var
SCOUT_CF_ACCESS_TOKEN="$(cloudflared access token --app https://pr-42.example.com)" \
  npx github:acoyfellow/scout sweep https://pr-42.example.com --inject --agent

# Service token via env vars
CF_ACCESS_CLIENT_ID=... CF_ACCESS_CLIENT_SECRET=... \
  npx github:acoyfellow/scout sweep https://pr-42.example.com --inject --agent

# Existing logged-in Chrome over CDP or Playwright storage state
npx github:acoyfellow/scout sweep https://pr-42.example.com --cdp http://127.0.0.1:9222 --inject
npx github:acoyfellow/scout sweep https://pr-42.example.com --storage-state auth.json --inject
```

## Development

```bash
npm run typecheck
npm test
npm run build
```

## License

MIT
