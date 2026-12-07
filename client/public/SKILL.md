---
name: scout
description: Run Scout's 4-plane verification engine (19 built-in layers including frontier roundtrip, symmetry, virtual-clock DST, multi-tab sync, capsule replay + formal Spock/TLA+, static Semguard, git-diff @mutant, selftest, diff-live, and self-ratcheting guards) on any live URL or PR preview.
---

# Scout Agent Skill

Use Scout whenever you edit frontend/fullstack code, inspect a live URL or PR preview, audit accessibility/security/races, or verify a bug fix.

## Default Agent Loop

1. **Sweep:**
```bash
npx github:acoyfellow/scout sweep <url> --inject --agent
```
2. **Fix the top finding** using its `where`, `why`, and `fix` lines.
3. **Verify that single finding** (~2s, or ~300ms for `mutate:diff`):
```bash
npx github:acoyfellow/scout verify <finding-id>
```
4. **Ratchet permanent guard** (optional, turns a fixed runtime bug into a 1ms static guard):
```bash
npx github:acoyfellow/scout ratchet <finding-id> --before <old-path> --after <new-path>
```
5. **Confirm zero regressions on PR vs prod:**
```bash
npx github:acoyfellow/scout diff-live <prod-url> <preview-url> --inject
```

## Choosing a Pack or Layer

| Pack | Layers | Use when |
|---|---|---|
| `fast` (default) | `cdp:coverage`, `net:hygiene`, `ui:matrix`, `a11y:wcag`, `sec:hygiene`, `spec:spock`, `static:semguard` | Fast everyday sweep |
| `deep` / `all` | All **19** built-in layers | Full pre-ship audit |
| `frontier` | `state:roundtrip`, `meta:symmetry`, `dst:clock`, `sync:tabs` | F5 reload drift, modal/undo symmetry, virtual-clock rollovers, multi-tab IndexedDB/logout sync |
| `a11y` | `ui:matrix`, `a11y:wcag` | WCAG 2.2 AA + overflow + Tab traps + menu shifts |
| `chaos` | `chaos:race`, `chaos:stream` | Double-submit, out-of-order response races, 500 spinners, offline recovery |
| `agent` | `sec:taint`, `agent:webmcp` | DOM-XSS, hidden agent prompt-injection channels, WebMCP rug-pulls & schema drift |
| `perf` | `cdp:coverage`, `net:hygiene`, `perf:frames`, `perf:inp` | Bundle size, 60fps scroll jank, click-to-paint INP |
| `bugs` | All bug layers (`ui:matrix`, `a11y:wcag`, `sec:*`, `agent:webmcp`, `mem:leaks`, `chaos:*`, `spec:spock`, `static:semguard`, `mutate:diff`) | Bug-focused hunt |
| `mutate` | `mutate:diff` | Git-diff mutation testing via `@mutant` |

## All 15 Built-in Layers

1. **`cdp:coverage`** -- V8 unused JS/CSS bytes per bundle (hash-normalized across rebuilds).
2. **`net:hygiene`** -- Missing compression, duplicate fetches, cache headers, cold-boot iframes.
3. **`ui:matrix`** -- Desktop + mobile (`390x844`) overflow, Tab focus traps, interactive menu layout shifts, console/page errors.
4. **`a11y:wcag`** -- Zero-dep WCAG 2.2 AA audit (`alt`, button names, form labels, `<html lang>`, `<title>`, `<main>`, heading order, duplicate IDs, `24x24px` touch targets, gradient-aware contrast).
5. **`sec:hygiene`** -- Deprecated CSP directives, mixed HTTP content, `javascript:` links, leaked DOM/storage secrets.
6. **`sec:taint`** -- Deterministic canary (`SCOUT_TAINT_9F3A`) into `innerHTML`/`insertAdjacentHTML` XSS sinks + hidden agent-readable prompt-injection channels (`aria-label`, `alt`, `hidden`, `display:none`).
7. **`agent:webmcp`** -- `navigator.modelContext` tool-poisoning rug-pull detection (registration-time vs runtime SHA-256), unconfirmed destructive tools, form-vs-schema drift.
8. **`perf:frames`** -- 60fps `rAF` scroll pacing (`p50`/`p95`/`max`, dropped `<30fps` frames).
9. **`perf:inp`** -- Real click/type-to-double-rAF paint latency per visible control.
10. **`mem:leaks`** -- Pre-click true-idle DOM mutation storm culprit + 3-cycle post-GC DOM/listener/heap leak detector.
11. **`chaos:stream`** -- Offline/reconnect fault recovery check.
12. **`chaos:race`** -- CDP `Fetch.requestPaused` double-submit (`2x` POST), out-of-order stale response overwrite, and HTTP `500` stuck spinner check.
13. **`spec:spock`** -- Native `spock check` + live JSONL `spock trace` (~130ms; pass `--spock`, `--spock-model`, `--spock-map`).
14. **`static:semguard`** -- Native `semguard check --no-server --format json` (pass `--semguard <dir>`).
15. **`mutate:diff`** -- Native `mutant run --line-range` on git-diff TypeScript hunks + `.scout/cache/mutants/` cache + ~300ms single-mutant `scout verify` (pass `--mutate <dir> --mutate-test "<cmd>"`).

## Additional Commands

- **`scout selftest <url> [--inject]`** -- Seeds live DOM/CDP faults (`a11y:wcag`, `ui:matrix`, `sec:hygiene`, `mem:leaks`) on the target app to prove each layer is `SENSITIVE` (not blind).
- **`scout diff-live <prod-url> <preview-url> [--pack ...] [--inject]`** -- Runs prod 2x to auto-mask pre-existing and flaky issues, then isolates only brand-new PR regressions and new HTTP 4xx/5xx failures.
- **`scout ratchet <finding-id> --before <path> --after <path>`** -- Synthesizes a permanent guard and admits it into `.scout/layers/ratchet.mjs` ONLY if `beforeHits > 0 && afterHits === 0`.
- **`scout mcp`** -- Starts stdio JSON-RPC 2.0 MCP server (`scout_sweep`, `scout_verify`, `scout_bench`, `scout_hunt`).

## Auth Without Secrets in argv

```bash
SCOUT_CF_ACCESS_TOKEN="$(cloudflared access token --app https://preview.example.com)" \
  npx github:acoyfellow/scout sweep https://preview.example.com --inject --agent
```
Also supports `CF_ACCESS_CLIENT_ID`/`CF_ACCESS_CLIENT_SECRET`, `--header-env`, `--storage-state auth.json`, and `--cdp http://127.0.0.1:9222`.

## Exit Codes

- `0` -- PASS / FIXED / ADMITTED / all selftest layers SENSITIVE
- `1` -- Findings / regressions / surviving mutant / selftest blind spot / ratchet rejected
- `2` -- Transport or `AUTH_REDIRECT` error
