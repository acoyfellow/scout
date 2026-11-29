# scout

Preview-only WebMCP diagnostics so coding agents inspect live preview URLs without booting local dev.

**Live demo:** [https://scout.customer0.dev](https://scout.customer0.dev)

## Measured A/B (local Chromium, `npm run bench`)

Run against the same preview page with 3 seeded bugs (a silent billing payload mismatch, a swallowed HTTP 500 on `/api/catalog`, and a horizontal overflow inside the preview frame):

| Arm | Time | Steps / Calls | Bugs caught | Secret redaction |
|---|---:|---:|---:|---|
| Playwright DOM / visual check | 1,517 ms | 6 steps | **0 / 3** | — |
| **Scout WebMCP diagnostics** | **247 ms** | **5 calls** | **3 / 3** | Verified (`[REDACTED]`) |

Why the DOM check missed all 3:
- `checkout_total_matches_payload`: UI displays `$24.50` after `SAVE50`, while `checkoutPayload.chargeCents` remains `4900` (`$49.00`).
- `zero_failed_fetches`: `GET /api/catalog?tag=pro&fail=1` returns HTTP `500`; the UI swallows the failure and renders `"No add-ons match this filter."`.
- `no_horizontal_overflow`: `#preview-frame` overflows horizontally (`266px` on desktop, `452px` on 390px mobile) while the outer document does not.

## Drop-in usage

```ts
import { mountScoutDiagnostics } from "@acoyfellow/scout"

mountScoutDiagnostics({
  appName: "acme-checkout-preview",
  previewRef: "pr-42.acme-checkout.pages.dev",
  getState: () => store.snapshot(),
  invariants: [
    {
      id: "checkout_total_matches_payload",
      title: "Displayed total matches charge payload",
      severity: "critical",
      check: () => ({
        ok: store.uiTotalCents === store.payloadChargeCents,
        expected: "uiTotalCents === payloadChargeCents",
        actual: `${store.uiTotalCents} vs ${store.payloadChargeCents}`,
        detail: "Verify visible discount reached checkout payload"
      })
    }
  ]
})
```

## Five WebMCP tools (`packages/scout/src/index.ts`)

`mountScoutDiagnostics(...)` registers on `document.modelContext`, `navigator.modelContext`, and `window.__SCOUT__` only on preview hosts (`localhost`, `127.0.0.1`, `*.pages.dev`, `*.workers.dev`, `pr-*`, `preview.*`, or `?scout=1`) and recursively redacts secret-shaped keys (`token`, `secret`, `cookie`, `password`, `auth`, `apiKey`, `session`):

1. `diag_health` — console errors, unhandled rejections, failed `fetch` traces, and overflow measurements.
2. `diag_state` — live redacted frontend state snapshot.
3. `diag_invariants` — app-registered assertions plus built-in network and overflow checks.
4. `diag_action` — app-registered safe diagnostic actions.
5. `diag_repro_ticket` — deterministic Markdown bug report with failing invariants and traces.

## Local development

```bash
npm install
npm run typecheck
npm test
npm run bench
npm run dev
```

## License

MIT
