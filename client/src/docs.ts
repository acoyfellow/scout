export type DocsQuadrantId = "tutorial" | "howto" | "reference" | "explanation"

export type DocsCodeBlock = {
  readonly id: string
  readonly label: string
  readonly lang: "bash" | "ts" | "yaml" | "tla"
  readonly code: string
}

export type DocsArticle = {
  readonly id: string
  readonly title: string
  readonly lead: string
  readonly steps?: readonly string[]
  readonly code?: readonly DocsCodeBlock[]
  readonly table?: {
    readonly headers: readonly string[]
    readonly rows: readonly (readonly string[])[]
  }
  readonly note?: string
}

export type DocsQuadrant = {
  readonly id: DocsQuadrantId
  readonly label: string
  readonly subtitle: string
  readonly summary: string
  readonly articles: readonly DocsArticle[]
}

export const DOCS_QUADRANTS: readonly DocsQuadrant[] = [
  {
    id: "tutorial",
    label: "Tutorial",
    subtitle: "Learning-oriented",
    summary: "Mount scout on a preview app and run your first autonomous bug hunt in under 5 minutes.",
    articles: [
      {
        id: "first-hunt",
        title: "Your first 5-minute preview hunt",
        lead: "Install the SDK, expose a small state snapshot and actions, and let the headless CLI fuzz and shrink failures.",
        steps: [
          "1. Install scout (and optionally everystate for TLA+ conformance) in your repo.",
          "2. Mount mountScoutDiagnostics() once at app startup. It automatically disables itself on production hosts.",
          "3. Start your preview server or deploy a PR preview URL.",
          "4. Run scout hunt against the preview URL. Exit code 0 means all invariants held; exit code 1 prints shrunk 1-2 step repros."
        ],
        code: [
          {
            id: "tut-install",
            label: "Install",
            lang: "bash",
            code: `npm install -D @acoyfellow/scout everystate`
          },
          {
            id: "tut-mount",
            label: "src/preview-scout.ts",
            lang: "ts",
            code: `import { mountScoutDiagnostics } from "@acoyfellow/scout"

mountScoutDiagnostics({
  appName: "my-checkout",
  previewRef: location.hostname,
  getState: () => store.snapshot(),
  reset: () => store.reset(),
  actions: [
    {
      name: "apply_coupon",
      description: "Apply a promo code",
      examples: [{ code: "SAVE50" }],
      run: ({ code }) => store.applyCoupon(String(code ?? "SAVE50"))
    },
    {
      name: "submit_checkout",
      description: "Submit the active cart",
      examples: [{}],
      run: () => store.submit()
    }
  ],
  invariants: [
    {
      id: "idempotent_submit",
      title: "Submit creates at most one order",
      severity: "critical",
      check: () => ({
        ok: store.orderCount <= 1,
        expected: "orderCount <= 1",
        actual: \`orderCount=\${store.orderCount}\`,
        detail: "Concurrent clicks must not charge twice"
      })
    }
  ]
})`
          },
          {
            id: "tut-run",
            label: "Run against local or preview URL",
            lang: "bash",
            code: `npx @acoyfellow/scout hunt http://127.0.0.1:5173 --auto`
          }
        ]
      }
    ]
  },
  {
    id: "howto",
    label: "How-to guides",
    subtitle: "Task-oriented",
    summary: "Copy-paste recipes for Cloudflare Workers accounts, GitHub Actions CI/CD, Cloudflare Access, and TLA+ specs.",
    articles: [
      {
        id: "cloudflare-workers",
        title: "Install on a Cloudflare Workers account (preview-only, zero prod overhead)",
        lead: "Wrap your Worker fetch handler with maybeInjectScoutPreview. It rewrites HTML via HTMLRewriter only on preview hosts (pr-*, preview.*, localhost, *.workers.dev) and leaves production responses byte-identical.",
        code: [
          {
            id: "how-worker",
            label: "worker/src/index.ts",
            lang: "ts",
            code: `import { maybeInjectScoutPreview } from "@acoyfellow/scout/worker"

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const response = await app.fetch(request, env)
    return maybeInjectScoutPreview(request, response, {
      appName: "my-checkout"
    })
  }
}`
          }
        ],
        note: "On production hostnames, maybeInjectScoutPreview returns the origin response byte-identical and never exposes /__scout/auto.js."
      },
      {
        id: "github-actions",
        title: "Run scout in CI/CD (GitHub Actions + Cloudflare Access)",
        lead: "Gate every PR preview deploy on three checks: autonomous fuzzing, main-vs-PR lockstep diffing, and optional TLA+ conformance. Pass Access headers when your preview sits behind Zero Trust.",
        code: [
          {
            id: "how-gha",
            label: ".github/workflows/preview-scout.yml",
            lang: "yaml",
            code: `name: Preview Scout
on:
  pull_request:

jobs:
  scout:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - run: npx playwright install chromium

      - name: Hunt PR preview (coverage + fault injection)
        run: |
          npx @acoyfellow/scout hunt "$PREVIEW_URL" \\
            --header "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" \\
            --header "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" \\
            --auto
        env:
          PREVIEW_URL: https://pr-\${{ github.event.pull_request.number }}.preview.example.com
          CF_ACCESS_CLIENT_ID: \${{ secrets.CF_ACCESS_CLIENT_ID }}
          CF_ACCESS_CLIENT_SECRET: \${{ secrets.CF_ACCESS_CLIENT_SECRET }}

      - name: Diff main vs PR preview (zero custom assertions)
        run: |
          npx @acoyfellow/scout diff "$MAIN_URL" "$PREVIEW_URL" \\
            --header "CF-Access-Client-Id: $CF_ACCESS_CLIENT_ID" \\
            --header "CF-Access-Client-Secret: $CF_ACCESS_CLIENT_SECRET" \\
            --auto
        env:
          MAIN_URL: https://staging.example.com
          PREVIEW_URL: https://pr-\${{ github.event.pull_request.number }}.preview.example.com
          CF_ACCESS_CLIENT_ID: \${{ secrets.CF_ACCESS_CLIENT_ID }}
          CF_ACCESS_CLIENT_SECRET: \${{ secrets.CF_ACCESS_CLIENT_SECRET }}`
          },
          {
            id: "how-local-access",
            label: "Local shell against an Access-protected preview (no secrets in argv)",
            lang: "bash",
            code: `SCOUT_CF_ACCESS_TOKEN="$(cloudflared access token --app https://pr-480.preview.example.com)" \\
  npx @acoyfellow/scout hunt https://pr-480.preview.example.com --inject --auto`
          }
        ]
      },
      {
        id: "tla-conform",
        title: "Check live previews against a TLA+ spec (everystate)",
        lead: "Write one small .tla contract for your critical state machine. scout runs everystate.check() in WASM (no Java), streams live browser transitions into everystate.conform(), and shrinks mismatches.",
        code: [
          {
            id: "how-tla",
            label: "Run TLA+ conformance in CI",
            lang: "bash",
            code: `npx @acoyfellow/scout conform https://pr-42.preview.example.com \\
  --spec specs/Checkout.tla \\
  --config specs/Checkout.cfg`
          }
        ],
        note: "Use hidden=0 and stutter=false (the defaults) so dropped or duplicated transitions fail loud instead of being silently absorbed."
      }
    ]
  },
  {
    id: "reference",
    label: "Reference",
    subtitle: "Information-oriented",
    summary: "Exact CLI commands, flags, exit codes, WebMCP diagnostic tools, and safety defaults.",
    articles: [
      {
        id: "cli-ref",
        title: "CLI commands & exit codes",
        lead: "Every command launches headless Chromium, connects to window.__SCOUT__, and returns deterministic exit codes for CI.",
        table: {
          headers: ["Command", "Purpose", "Exit 0", "Exit 1"],
          rows: [
            ["scout hunt <url>", "Fuzz state graph, inject faults, shrink failures", "0 invariant failures", "1+ failures shrunk"],
            ["scout diff <base> <pr>", "Run identical actions on main and PR in lockstep", "Every state hash matched", "Divergence found & shrunk"],
            ["scout conform <url>", "Check .tla model + verify live trace via everystate", "Spec ok & trace conforms", "Spec or trace mismatch"]
          ]
        },
        code: [
          {
            id: "ref-flags",
            label: "Common flags",
            lang: "bash",
            code: `--inject                 Inject auto-scout via Playwright (zero target-app setup)
--auto                   Auto-discover actions from diag_actions()
--steps <N>              Override exploration step budget
--header "Name: Value"   Repeat for non-secret headers
--header-env "Name: VAR" Read header value from env (keeps secrets out of argv)
--storage-state <file>   Reuse Playwright auth cookies/localStorage JSON
--cmux <surface:N>       Drive an already-authenticated cmux browser surface
--cdp <http://host:port> Attach to an already-signed-in Chromium CDP session
--record <out.webm>      Capture a Chromium video of the live hunt
--spec <file.tla>        Custom TLA+ specification for scout conform
--config <file.cfg>      Custom TLC config for scout conform
--json                   Emit machine-readable JSON report to stdout`
          }
        ]
      },
      {
        id: "builtin-invariants",
        title: "Built-in auto-scout invariants (9 checks)",
        lead: "Injected automatically by /__scout/auto.js with zero app-specific code. Add domain invariants alongside them for business logic.",
        table: {
          headers: ["Invariant", "Severity", "What it catches"],
          rows: [
            ["zero_console_errors", "high", "Uncaught exceptions, unhandled promise rejections, and console.error logs"],
            ["zero_failed_fetches", "high", "HTTP 4xx/5xx responses or dropped network calls during interaction"],
            ["no_silent_mutation_failure", "high", "Failed POST/PUT/PATCH/DELETE calls that surface zero visible error feedback"],
            ["no_occluded_modal", "high", "Open modal dialogs trapped behind another dialog or higher z-index layer"],
            ["no_horizontal_overflow", "medium", "Document scrollWidth exceeding viewport innerWidth across desktop and mobile"],
            ["no_occluded_controls", "medium", "Visible primary buttons blocked from pointer hits via elementFromPoint"],
            ["no_clipped_focus_ring", "medium", "Focused inputs or buttons whose outline/ring is clipped by an overflow ancestor"],
            ["no_low_contrast_controls", "medium", "Visible text buttons falling below the 3.0:1 contrast floor"],
            ["no_duplicate_fetches", "low", "Redundant identical GET request bursts fired within a 2.5s window"]
          ]
        }
      },
      {
        id: "tools-ref",
        title: "WebMCP diagnostic tools",
        lead: "Mounted onto document.modelContext, navigator.modelContext, and window.__SCOUT__ on preview hosts.",
        table: {
          headers: ["Tool", "Returns / Behavior"],
          rows: [
            ["diag_health", "App name, preview ref, git SHA, console errors, failed fetches"],
            ["diag_state", "Secret-redacted state snapshot plus FNV-1a stateHash"],
            ["diag_invariants", "Evaluates all registered invariants plus built-in fetch/console checks"],
            ["diag_actions", "Lists typed actions, descriptions, and example parameter payloads"],
            ["diag_action", "Runs a named action (or __reset__ to restore initial state)"],
            ["diag_fault", "Injects deterministic fetch chaos (match, status, delayMs, once, networkError)"],
            ["diag_repro_ticket", "Formats a Markdown issue ticket from current failing invariants"]
          ]
        }
      },
      {
        id: "safety-ref",
        title: "Preview guardrails & secret redaction",
        lead: "Enabled by default so diagnostic tools never leak secrets or ship to end users.",
        table: {
          headers: ["Guard", "Default behavior"],
          rows: [
            ["Allowed preview hosts", "localhost, 127.0.0.1, *.pages.dev, *.workers.dev, pr-*, preview.*, staging.*"],
            ["Production hosts", "mountScoutDiagnostics returns a no-op handle; Worker middleware skips HTMLRewriter"],
            ["Redacted keys", "Any key matching token, secret, cookie, password, auth, apiKey, or session -> [REDACTED]"]
          ]
        }
      }
    ]
  },
  {
    id: "explanation",
    label: "Explanation",
    subtitle: "Understanding-oriented",
    summary: "Why state-machine fuzzing, lockstep diffing, and TLA+ conformance replace brittle E2E scripts.",
    articles: [
      {
        id: "why-state-machines",
        title: "Why fuzz the state machine instead of pixels",
        lead: "Screenshot loops and CSS-selector scripts break on layout tweaks while missing silent bugs like payload drift, out-of-order fetch races, and duplicate charges.",
        steps: [
          "Typed actions replace brittle selectors: the preview tells agents what transitions exist and what state hash each step reached.",
          "Fault injection belongs in the browser harness: injecting a 500 or a 140ms delay on one query parameter reproduces races deterministically in milliseconds.",
          "Delta-debugging makes findings cheap to fix: a 10-step exploration walk shrinks down to the exact 1-2 steps that reproduce the bug."
        ]
      },
      {
        id: "three-oracles",
        title: "How the three oracles stack",
        lead: "Each mode removes a different class of manual test maintenance.",
        table: {
          headers: ["Oracle", "What you write", "What it catches"],
          rows: [
            ["Fuzzer (hunt)", "0 lines (9 built-ins) + optional domain invariants", "Broken promises under faults, races, contrast/focus/modal traps, and concurrency"],
            ["Diff (diff)", "Nothing (0 assertions)", "Any silent state regression between main and a PR preview"],
            ["TLA+ (conform)", "One 40-line .tla spec", "Design bugs before coding + live code deviating from the spec"]
          ]
        }
      },
      {
        id: "spec-reality-loop",
        title: "The Spec ↔ Live Reality loop",
        lead: "Model checkers alone prove paper designs; browser fuzzers alone miss cross-turn protocol invariants. Combining both in WASM closes the gap.",
        steps: [
          "1. Slice by promise, not file: keep each .tla spec to 4–5 contract-relevant variables (turn lifecycle, composer queue, lease ownership) so everystate checks the full state graph in ~10 ms with zero Java.",
          "2. Prove the fix before touching code: run a broken config to confirm the counterexample exists, then verify the guarded config passes with 0 violations.",
          "3. Replay and conform live: scout drives the live PR preview with diag_fault delays/500s, streams observed transitions into everystate.conform() with hidden=0 and stutter=false so dropped or duplicated transitions fail loud, and delta-debugs mismatches down to 1–2 steps."
        ]
      },
      {
        id: "field-report",
        title: "Field report: 6-round dogfood sweep",
        lead: "Measured results from running scout + everystate across a live Cloudflare Workers and Durable Objects web app over six consecutive passes.",
        table: {
          headers: ["Category", "Proven outcome"],
          rows: [
            ["Async & cross-session state bugs", "Caught remote-turn overwrite race, cross-session approval leak, and queued-message hijack across sessions (proved with TLA+ counterexamples)"],
            ["Silent write & submit failures", "Caught unguarded HTTP 500 handlers and double-submit races across 5 views"],
            ["Overlay, keyboard & contrast traps", "Caught Escape-trapped command palette, shortcut collision occluding modals behind drawers, clipped focus rings, and 2.58:1 low-contrast primary buttons"],
            ["Cold-boot network efficiency", "Cut cold-boot API calls from 17 to 11 (-35%) and eliminated duplicate GET bursts across every panel"]
          ]
        },
        note: "Every generic bug class discovered during the sweep was folded back into scout's built-in auto-scout invariants (4 checks -> 9 checks)."
      }
    ]
  }
]
