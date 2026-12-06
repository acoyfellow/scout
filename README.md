# scout

**Fuzz the state machine, not the pixels.**

Autonomous WebMCP state-graph fuzzer, chaos fault injector, counterexample shrinker, and `main`-vs-PR differential oracle for live preview deploys.

**Live arena:** [https://scout.customer0.dev](https://scout.customer0.dev)

## What it does

Instead of pointing agents at screenshots and brittle CSS selectors, a preview deploy mounts `mountScoutDiagnostics(...)` and exposes a typed transition system over WebMCP (`document.modelContext`, `navigator.modelContext`, `window.__SCOUT__`):

- **`stateHash` coverage signal** (FNV-1a over redacted state) so agents map newly reached states instead of repeating clicks.
- **Deterministic fault & race injector (`diag_fault`)** so agents inject HTTP 500s, network drops, and out-of-order response delays (`delayMs`, `once`) directly on `fetch`.
- **Delta-debugging counterexample shrinker (`shrinkTrace`)** that replays and minimizes a long exploration walk down to the exact 1–2 step reproducer.
- **Lockstep differential PR oracle (`runDifferentialOracle`)** that feeds the identical semantic action trace into `main` and `pr-42` side by side and diffs every state field with **zero custom assertions**.
- **TLA+ conformance oracle + spec-guided chaos (`everystate` WASM)**: model-check a `.tla` spec in milliseconds (no Java), stream live `scout` action/fault traces into `everystate.conform()`, delta-debug non-conforming runs to 1–2 step repros, and replay broken-model counterexamples against the live preview.
- **Preview-only & secret-redacted**: refuses plain production domains by default and recursively replaces `token`, `secret`, `cookie`, `password`, `auth`, `apiKey`, and `session` keys with `[REDACTED]`.

## Headless CLI (works against live prod right now)

```bash
# 1. Autonomous state-graph hunt + race/500 fault injection + delta-debugging shrinker
node bin/scout.mjs hunt https://scout.customer0.dev/

# 2. Differential lockstep oracle (main vs PR preview, zero assertions required)
node bin/scout.mjs diff "https://scout.customer0.dev/?mode=clean" "https://scout.customer0.dev/"

# 3. TLA+ model check + live trace conformance + spec-guided chaos replay (everystate WASM)
node bin/scout.mjs conform "https://scout.customer0.dev/?mode=clean"
node bin/scout.mjs conform "https://scout.customer0.dev/"

# 4. 1-line prod onboarding + immediate zero-instrumentation baseline sweep
node bin/scout.mjs onboard https://my.ax.example.com/ --report /api/scout/report
```

## 1-line prod watchdog onboarding

```ts
// Cloudflare Worker (1 line)
import { withScout } from "@acoyfellow/scout/worker"
export default withScout(app, { mode: "prod", appName: "my-app", reportUrl: "/api/scout/report" })

// Hono (1 line)
import { scoutMiddleware } from "@acoyfellow/scout/worker"
app.use("*", scoutMiddleware({ mode: "prod", appName: "my-app", reportUrl: "/api/scout/report" }))
```

By default `mode` is `"preview"` (refuses plain production domains). Passing `mode: "prod"` explicitly opts into passive prod watchdog injection with per-release `localStorage` deduplication and `?scout=silent` opt-out.

## Drop-in preview contract

```ts
import { mountScoutDiagnostics } from "@acoyfellow/scout"

mountScoutDiagnostics({
  appName: "acme-checkout-preview",
  previewRef: "pr-42.acme-checkout.pages.dev",
  getState: () => store.snapshot(),
  reset: () => store.reset(),
  actions: [
    { name: "apply_coupon", description: "Apply promo", examples: [{ code: "SAVE50" }], run: ({ code }) => store.applyCoupon(code) },
    { name: "select_filter", description: "Filter add-ons", examples: [{ tag: "pro" }, { tag: "security" }], run: ({ tag }) => store.load(tag) },
    { name: "submit_checkout", description: "Submit order", examples: [{}], run: () => store.submit() }
  ],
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

## Local verification

```bash
npm install
npm run typecheck
npm test
npm run build
```

## License

MIT
