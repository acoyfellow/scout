import { BUILTIN_LAYER_COUNT, LAYER_CATALOG } from "../../packages/scout/src/layers/catalog"

export type DocsQuadrantId = "tutorial" | "layers" | "howto" | "reference" | "explanation"
export type DocsPlaneId = "all" | "runtime" | "frontier" | "formal" | "static" | "mutation"

export type LayerArticleMeta = {
  readonly plane: Exclude<DocsPlaneId, "all">
  readonly planeLabel: string
  readonly layerId: string
  readonly shortTitle: string
  readonly packs: readonly string[]
}

export const classifyLayerArticle = (article: DocsArticle): LayerArticleMeta | null => {
  const m = article.title.match(/^\d+\.\s+([a-z0-9:_-]+)\s+—\s+(.+)$/i)
  if (!m) return null
  const layerId = m[1]!
  const shortTitle = m[2]!
  const lead = article.lead
  let plane: Exclude<DocsPlaneId, "all"> = "runtime"
  let planeLabel = "Runtime"
  if (lead.includes("(Frontier)")) {
    plane = "frontier"
    planeLabel = "Frontier"
  } else if (lead.includes("Plane: Formal")) {
    plane = "formal"
    planeLabel = "Formal"
  } else if (lead.includes("Plane: Static")) {
    plane = "static"
    planeLabel = "Static"
  } else if (lead.includes("Plane: Mutation")) {
    plane = "mutation"
    planeLabel = "Mutation"
  }
  const packsMatch = lead.match(/Packs:\s*([^·(]+)/i)
  const packs = packsMatch
    ? packsMatch[1]!
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : []
  return { plane, planeLabel, layerId, shortTitle, packs }
}

export type DocsCodeBlock = {
  readonly id: string
  readonly label: string
  readonly lang: "ts" | "bash" | "tla" | "json"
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
    label: "Tutorials",
    subtitle: "Learning-oriented",
    summary: "Run your first zero-install sweep, connect Scout to a coding agent via MCP or CLI, and verify a fix in ~2 seconds.",
    articles: [
      {
        id: "first-sweep",
        title: "Your first sweep on any live URL (zero install)",
        lead: "Point Scout at any local dev server or PR preview with --inject. One browser boot runs all default layers and writes receipts to .scout/findings/.",
        steps: [
          "1. Run scout sweep with --inject --agent against any URL.",
          "2. Fix the top finding using its exact where/why/fix attribution.",
          "3. Re-check only that finding in ~2s with scout verify <id>.",
          "4. Optionally turn any runtime finding into a permanent 1ms guard with scout ratchet <id>."
        ],
        code: [
          {
            id: "tut-sweep",
            label: "Terminal",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep https://scout.customer0.dev/ --inject --agent
npx github:acoyfellow/scout verify f_ea213231

# Deep pass across all ${BUILTIN_LAYER_COUNT} built-in layers
npx github:acoyfellow/scout sweep https://scout.customer0.dev/ --inject --pack deep --agent`
          }
        ],
        note: "Exit code 0 = PASS / FIXED, 1 = findings reported, 2 = AUTH_REDIRECT or transport error."
      },
      {
        id: "connect-agent-mcp",
        title: "Connect Scout to Claude Code, Cursor, or Pi via MCP",
        lead: "Scout ships a zero-dependency stdio JSON-RPC 2.0 MCP server exposing scout_sweep, scout_verify, scout_bench, and scout_hunt.",
        code: [
          {
            id: "tut-mcp",
            label: "mcp.json",
            lang: "json",
            code: `{
  "mcpServers": {
    "scout": {
      "command": "npx",
      "args": ["-y", "github:acoyfellow/scout", "mcp"]
    }
  }
}`
          },
          {
            id: "tut-skill",
            label: "Drop-in Agent Skill",
            lang: "bash",
            code: `curl -fsSL https://scout.customer0.dev/SKILL.md -o .agents/skills/scout/SKILL.md`
          }
        ]
      }
    ]
  },
  {
    id: "layers",
    label: `Layers (${BUILTIN_LAYER_COUNT})`,
    subtitle: "Layer-by-layer guide",
    summary: "Every built-in Scout layer across all 4 planes: runtime browser (16, including 4 frontier layers), formal (1), static (1), and mutation (1). Powered by 5 future-proof LayerContext seams (actors, seed/clock, targets, canonical digest, trace bus).",
    articles: [
      {
        id: "layer-cdp-coverage",
        title: "1. cdp:coverage — Unused JS & CSS byte audit",
        lead: "Plane: Runtime browser · Packs: fast, perf, deep · Primitive: CDP Profiler.startPreciseCoverage + CSS.startRuleUsageTracking.",
        steps: [
          "Detects: Large JavaScript and CSS bundles where >50% of transferred bytes never execute during cold boot.",
          "Stability: Normalizes content-hashed filenames (index-a1b2c3d4.js -> index.js) so scout verify matches across rebuilds.",
          "Fix path: Code-split routes/drawers behind dynamic import() or drop dead vendor code."
        ],
        code: [
          {
            id: "cmd-cdp-coverage",
            label: "Run cdp:coverage",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --layers cdp:coverage --agent`
          }
        ]
      },
      {
        id: "layer-net-hygiene",
        title: "2. net:hygiene — Compression, duplicate fetches & boot waste",
        lead: "Plane: Runtime browser · Packs: fast, perf, deep · Primitive: Network response headers + transfer ledger.",
        steps: [
          "Detects: Uncompressed large text/JS/CSS responses, duplicate identical URL fetches on cold boot, missing immutable cache headers on hashed assets, and eager cold-boot iframes.",
          "Why it matters: Directly cuts transfer bytes and cold-load waterfalls without guessing.",
          "Verify: Replays cold boot and confirms the exact asset or duplicate request is cleared."
        ],
        code: [
          {
            id: "cmd-net-hygiene",
            label: "Run net:hygiene",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --layers net:hygiene --agent`
          }
        ]
      },
      {
        id: "layer-ui-matrix",
        title: "3. ui:matrix — Desktop/mobile overflow, Tab traps & menu shifts",
        lead: "Plane: Runtime browser · Packs: fast, bugs, a11y, deep · Primitive: Viewport matrix (1280x900 + 390x844), keyboard Tab walk, interactive control rect diff.",
        steps: [
          "Detects: Horizontal overflow on desktop or mobile (390x844), keyboard focus traps where Tab stops advancing, horizontal tab/menu bars that wrap or shift >=8px Y / >=24px X when clicked, and uncaught console/page errors.",
          "Verify: Re-checks the exact viewport/control checkId from the saved receipt.",
          "FP guardrail: Measures pre-click rects with scroll offsets per button group so intentional scrolling never triggers false shifts."
        ],
        code: [
          {
            id: "cmd-ui-matrix",
            label: "Run ui:matrix",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --layers ui:matrix --agent`
          }
        ]
      },
      {
        id: "layer-a11y-wcag",
        title: "4. a11y:wcag — Zero-dep WCAG 2.2 AA accessibility audit",
        lead: "Plane: Runtime browser · Packs: fast, bugs, a11y, deep · Primitive: In-page DOM + computed style luminance audit (5-40ms).",
        steps: [
          "Detects: Visible <img> missing alt (1.1.1), unnamed buttons/links/tabs (4.1.2), unlabeled form inputs (1.3.1), missing <html lang> (3.1.1), missing <title> (2.4.2), missing <main> landmark (1.3.1), skipped heading levels (1.3.1), duplicate DOM ids (4.1.1), touch targets <24x24px (2.5.8), and low text contrast <4.5:1 normal / <3:1 large (1.4.3).",
          "FP guardrail: Walks up transparent ancestors and parses CSS linear-gradient color stops; excludes inline paragraph links from 24px target size checks.",
          "Verify: Re-audits the exact rule:selector checkId in milliseconds."
        ],
        code: [
          {
            id: "cmd-a11y-wcag",
            label: "Run a11y:wcag (or --pack a11y)",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --pack a11y --agent`
          }
        ]
      },
      {
        id: "layer-sec-hygiene",
        title: "5. sec:hygiene — CSP directives, mixed content & leaked secrets",
        lead: "Plane: Runtime browser · Packs: fast, bugs, deep · Primitive: Response CSP header parser + DOM/storage scanner.",
        steps: [
          "Detects: Deprecated/unrecognized CSP directives (e.g. navigate-to, plugin-types, block-all-mixed-content), mixed HTTP subresources on HTTPS pages, javascript: href links, and JWT/API keys exposed in URLs or localStorage.",
          "Verify: Re-checks the exact header or DOM selector on the live response."
        ],
        code: [
          {
            id: "cmd-sec-hygiene",
            label: "Run sec:hygiene",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --layers sec:hygiene --agent`
          }
        ]
      },
      {
        id: "layer-sec-taint",
        title: "6. sec:taint — DOM-XSS & agent prompt-injection canary taint",
        lead: "Plane: Runtime browser · Packs: agent, bugs, deep · Primitive: Deterministic canary (SCOUT_TAINT_9F3A) + innerHTML/insertAdjacentHTML sink hooks + hidden-channel scanner.",
        steps: [
          "Detects (Critical): Untrusted user input flowing unsanitized into innerHTML or insertAdjacentHTML sinks.",
          "Detects (High): Agent-channel prompt-injection hygiene — user input reaching places agents read and humans do not see (aria-label, alt, title, hidden DOM, display:none, opacity:0, font-size:0).",
          "FP guardrail: Never flags static framework innerHTML calls; emits a finding only when the seeded canary arrives at a sink."
        ],
        code: [
          {
            id: "cmd-sec-taint",
            label: "Run sec:taint",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --layers sec:taint --agent`
          }
        ]
      },
      {
        id: "layer-agent-webmcp",
        title: "7. agent:webmcp — WebMCP contract, drift & tool-poisoning detector",
        lead: "Plane: Runtime browser · Packs: agent, bugs, deep · Primitive: navigator.modelContext registration shim + SHA-256 description/schema snapshots.",
        steps: [
          "Detects (Critical): Tool-poisoning rug-pulls where a registered WebMCP tool mutates its description or schema mid-session.",
          "Detects (High): Destructive/financial tools (delete, charge, refund, revoke) lacking a confirm/dryRun param or annotations.destructiveHint.",
          "Detects (High): Schema drift where visible HTML forms mark a field required but the registered WebMCP tool omits it from inputSchema.required."
        ],
        code: [
          {
            id: "cmd-agent-webmcp",
            label: "Run agent:webmcp (or --pack agent)",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --pack agent --agent`
          }
        ]
      },
      {
        id: "layer-perf-frames",
        title: "8. perf:frames — 60fps scroll frame pacing",
        lead: "Plane: Runtime browser · Packs: perf, deep · Primitive: requestAnimationFrame delta sampling during real wheel scrolling.",
        steps: [
          "Detects: Main-thread scroll jank with p50/p95/max frame times and dropped frames (<30fps / >33ms).",
          "Why it matters: Catches heavy scroll handlers, blur/shadow repaint storms, and synchronous layout thrashing missed by static load metrics."
        ],
        code: [
          {
            id: "cmd-perf-frames",
            label: "Run perf:frames",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --layers perf:frames --agent`
          }
        ]
      },
      {
        id: "layer-perf-inp",
        title: "9. perf:inp — Real click-to-paint latency",
        lead: "Plane: Runtime browser · Packs: perf, deep · Primitive: Real control interaction timed to double requestAnimationFrame paint commit.",
        steps: [
          "Detects: Sluggish buttons, tabs, and inputs whose synchronous JS handlers block the next frame beyond 120ms/200ms.",
          "Attribution: Names the exact clicked control selector and measured paint latency in ms."
        ],
        code: [
          {
            id: "cmd-perf-inp",
            label: "Run perf:inp",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --layers perf:inp --agent`
          }
        ]
      },
      {
        id: "layer-mem-leaks",
        title: "10. mem:leaks — Idle DOM mutation storms & post-GC leaks",
        lead: "Plane: Runtime browser · Packs: bugs, deep · Primitive: Pre-click 450ms MutationObserver culprit tracker + 3-cycle CDP HeapProfiler.collectGarbage + Performance.getMetrics.",
        steps: [
          "Detects: True-idle DOM mutation storms (>120 mutations/sec with zero user input) attributed to the exact element and attribute (e.g. 84x attr:x on rect).",
          "Detects: Monotonic post-GC growth in DOM Nodes, JS Event Listeners, or JSHeapUsedSize across 3 repeated interaction cycles after warmup.",
          "FP guardrail: Measures idle mutations before any Scout clicks so interaction animations never cause false alarms."
        ],
        code: [
          {
            id: "cmd-mem-leaks",
            label: "Run mem:leaks",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --layers mem:leaks --agent`
          }
        ]
      },
      {
        id: "layer-chaos-stream",
        title: "11. chaos:stream — Offline & reconnect fault recovery",
        lead: "Plane: Runtime browser · Packs: chaos, bugs, deep · Primitive: CDP Network.emulateNetworkConditions offline toggle + reconnect check.",
        steps: [
          "Detects: Uncaught runtime exceptions or blank/crashed UI when the network drops and recovers mid-session.",
          "Verify: Replays the offline/online toggle and confirms zero crashes."
        ],
        code: [
          {
            id: "cmd-chaos-stream",
            label: "Run chaos:stream",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --layers chaos:stream --agent`
          }
        ]
      },
      {
        id: "layer-chaos-race",
        title: "12. chaos:race — Double-submit, out-of-order responses & 500 spinners",
        lead: "Plane: Runtime browser · Packs: chaos, bugs, deep · Primitive: CDP Fetch.requestPaused deterministic network reordering & fault injection.",
        steps: [
          "Detects (double_submit): Delays the first non-GET mutation by 450ms and clicks submit twice; flags if >=2 concurrent POST/PUT/DELETE requests hit the same endpoint.",
          "Detects (out_of_order_race): Holds filter/search request #1, lets request #2 settle, then releases #1; flags if the stale response overwrites the active view.",
          "Detects (unhandled_5xx): Injects HTTP 500 on submit; flags uncaught rejections or stuck aria-busy/spinner states with no role=alert recovery."
        ],
        code: [
          {
            id: "cmd-chaos-race",
            label: "Run chaos:race (or --pack chaos)",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --pack chaos --agent`
          }
        ]
      },
      {
        id: "layer-spec-spock",
        title: "13. spec:spock — Formal state-machine trace verification",
        lead: "Plane: Formal · Packs: fast, bugs, deep (0ms no-op without --spock) · Primitive: Native spock check --json + live JSONL spock trace (~130ms).",
        steps: [
          "Detects: State-machine invariant violations in the spec itself AND live UI-to-spec trace divergences (e.g. payload_cents: live=4900 vs spec=2450).",
          "Custom mapping: Pass --spock-map map.mjs exporting projectState() and projectAction() to map any app's runtime state onto your Spock model."
        ],
        code: [
          {
            id: "cmd-spec-spock",
            label: "Run spec:spock",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 \\
  --layers spec:spock \\
  --spock checkout.spock \\
  --spock-map checkout-map.mjs \\
  --agent`
          }
        ]
      },
      {
        id: "layer-static-semguard",
        title: "14. static:semguard — Fast static AST/Datalog rule checks",
        lead: "Plane: Static · Packs: fast, bugs, deep (0ms no-op without --semguard) · Primitive: Native semguard check --no-server --format json.",
        steps: [
          "Detects: Unbaselined static code violations (anti-slop, hardcoded secrets, unsafe patterns, repo-specific Datalog rules) mapped into Scout's ranked finding format.",
          "Why it matters: Unifies static code rules with runtime findings in one prioritized agent brief."
        ],
        code: [
          {
            id: "cmd-static-semguard",
            label: "Run static:semguard",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --layers static:semguard --semguard . --agent`
          }
        ]
      },
      {
        id: "layer-perf-trace",
        title: "20. perf:trace — Long-Animation-Frame forced reflow & script blame",
        lead: "Plane: Runtime browser · Packs: perf, deep · Primitive: PerformanceObserver(long-animation-frame) with scripts[].sourceURL & forcedStyleAndLayoutDuration.",
        steps: [
          "Detects: Synchronous forced style/layout reflows (>=24ms) and blocking Long Animation Frames (>=140ms) attributed directly to the offending source file, package (nm:*), and function.",
          "Zero-overhead attribution: Upgrades perf:frames and perf:inp symptoms into one-shot fixable call sites."
        ],
        code: [
          {
            id: "cmd-perf-trace",
            label: "Run perf:trace",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep https://scout.customer0.dev/abomination?chaos=1 --inject --layers perf:trace --agent`
          }
        ]
      },
      {
        id: "layer-perf-wire",
        title: "21. perf:wire — Bidirectional WebSocket, SSE & POST wire budget",
        lead: "Plane: Runtime browser · Packs: perf, deep · Primitive: CDP Network.webSocketFrameReceived/Sent + EventSource wrapper + POST TX bytes.",
        steps: [
          "Detects: Realtime WS/SSE idle chatter storms (>=20 frames/s or >=120 KB/s) and oversized single WS/SSE/POST frames (>=256KB).",
          "Catches duplicate broadcast loops and unbounded snapshot pushes that static HTTP network checks miss."
        ],
        code: [
          {
            id: "cmd-perf-wire",
            label: "Run perf:wire",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep https://scout.customer0.dev/abomination?chaos=1 --inject --layers perf:wire --agent`
          }
        ]
      },
      {
        id: "layer-perf-boot",
        title: "22. perf:boot — Cold-boot script parse/eval waterfall",
        lead: "Plane: Runtime browser · Packs: perf, deep · Primitive: LoAF classic-script/module-script evaluation durations during boot.",
        steps: [
          "Detects: Any single script blocking the main thread >=80ms during cold boot — catching accidental eager top-level imports of heavy libraries."
        ],
        code: [
          {
            id: "cmd-perf-boot",
            label: "Run perf:boot",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep https://scout.customer0.dev/abomination?chaos=1 --inject --layers perf:boot --agent`
          }
        ]
      },
      {
        id: "layer-perf-renders",
        title: "23. perf:renders — Active input commit-storm & wasted re-render attribution",
        lead: "Plane: Runtime browser · Packs: perf, deep · Primitive: __REACT_DEVTOOLS_GLOBAL_HOOK__ fiber commit probe + framework-agnostic MutationObserver fan-out.",
        steps: [
          "Detects: Wasted React fiber re-renders (>=30 unchanged fibers on a single keystroke) and framework-agnostic DOM fan-out storms (>=160 mutated nodes per input)."
        ],
        code: [
          {
            id: "cmd-perf-renders",
            label: "Run perf:renders",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep https://scout.customer0.dev/abomination?chaos=1 --inject --layers perf:renders --agent`
          }
        ]
      },
      {
        id: "layer-mutate-diff",
        title: "19. mutate:diff — Plane #4 git-diff mutation testing via @mutant",
        lead: "Plane: Mutation · Packs: mutate, bugs, deep (0ms no-op without --mutate) · Primitive: Native mutant run --line-range S-E + .scout/cache/mutants/ content cache.",
        steps: [
          "Detects: Surviving operator mutations (< vs <=, && vs ||, return true vs false, === vs !==) strictly on git-changed non-test TypeScript hunks — catching 100%-covered lines that have zero real assertion protection.",
          "Budget & cache: Caps at 25 mutants per sweep and caches results by file+range+command hash so unchanged hunks cost 0ms.",
          "Single-mutant verify: scout verify <id> re-runs ONLY that exact line and operator in ~300ms (no browser boot). Fixed = mutant killed."
        ],
        code: [
          {
            id: "cmd-mutate-diff",
            label: "Run mutate:diff + single-mutant verify",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 \\
  --layers mutate:diff \\
  --mutate . \\
  --mutate-test "npx vitest related --run" \\
  --agent

npx github:acoyfellow/scout verify <finding-id>`
          }
        ]
      },
      {
        id: "layer-state-roundtrip",
        title: "16. state:roundtrip — F5 reload identity & bfcache audit",
        lead: "Plane: Runtime browser (Frontier) · Packs: frontier, bugs, deep · Primitive: Canonical ARIA digest before/after F5 reload + Cache-Control/unload bfcache audit.",
        steps: [
          "Detects: Interactive tabs/filters whose selected state silently reverts to default on page reload (reload(S) != S), plus Cache-Control: no-store or window.onunload handlers that block instant Back/Forward cache restore.",
          "Zero heuristics: Compares canonical ARIA digests before click, after click, and after F5 reload."
        ],
        code: [
          {
            id: "cmd-state-roundtrip",
            label: "Run state:roundtrip",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --layers state:roundtrip --agent`
          }
        ]
      },
      {
        id: "layer-meta-symmetry",
        title: "17. meta:symmetry — Metamorphic A -> B -> B^-1 identity",
        lead: "Plane: Runtime browser (Frontier) · Packs: frontier, bugs, deep · Primitive: Inverse-pair discovery (dialogs, aria-expanded toggles) + canonical body/html style & inert digest.",
        steps: [
          "Detects: Closing a modal or drawer that leaves body/html overflow:hidden (frozen scroll), stray [inert] locking out all clicks, or orphaned visible dialogs — dead-page bugs with zero console errors.",
          "No written expectations needed: Asserts A -> B -> B^-1 restores pre-action state."
        ],
        code: [
          {
            id: "cmd-meta-symmetry",
            label: "Run meta:symmetry",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --layers meta:symmetry --agent`
          }
        ]
      },
      {
        id: "layer-dst-clock",
        title: "18. dst:clock — Deterministic virtual clock + failure capsules",
        lead: "Plane: Runtime browser (Frontier) · Packs: frontier, bugs, deep · Primitive: Seeded PRNG + injected virtual Date/timer clock (+55m token boundary, +24h rollover) + scout replay.",
        steps: [
          "Detects: Token-refresh timer crashes at +55min, midnight/expiry rollovers at +24h, and stale unmounted timer callbacks — compressed into milliseconds.",
          "Failure capsules & flake detection: Every high/critical sweep writes .scout/capsules/<id>.json; run scout replay <capsule> to replay twice under the same seed and pinpoint exact trace divergence."
        ],
        code: [
          {
            id: "cmd-dst-clock",
            label: "Run dst:clock + double-replay flake check",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --layers dst:clock --seed s42 --capsule cap.json
npx github:acoyfellow/scout replay cap.json`
          }
        ]
      },
      {
        id: "layer-sync-tabs",
        title: "19. sync:tabs — Multi-tab IndexedDB & cross-tab logout fuzzer",
        lead: "Plane: Runtime browser (Frontier) · Packs: frontier, bugs, deep · Primitive: ctx.actors.spawn({ sameContext: true }) opening Tab B alongside Tab A.",
        steps: [
          "Detects: IndexedDB schema-upgrade deadlocks where Tab B fires onblocked because Tab A omitted db.onversionchange = () => db.close(), plus cross-tab logout desync where logging out in Tab A leaves Tab B authenticated.",
          "Future-proof seam: Built on ctx.actors, enabling any userland CRDT/local-first multi-tab layer in .scout/layers/."
        ],
        code: [
          {
            id: "cmd-sync-tabs",
            label: "Run sync:tabs",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep http://localhost:5173 --inject --layers sync:tabs --agent`
          }
        ]
      }
    ]
  },
  {
    id: "howto",
    label: "How-to guides",
    subtitle: "Task-oriented",
    summary: "Practical recipes for selftest, differential preview-vs-prod sweeps, self-ratcheting guards, custom repo layers, and authenticated previews.",
    articles: [
      {
        id: "how-selftest",
        title: "Prove Scout is not blind on your app (scout selftest)",
        lead: "Seed live DOM/CDP faults directly into your running app in 1 browser boot to verify every layer's real sensitivity (no rebuild required).",
        code: [
          {
            id: "how-selftest-cmd",
            label: "Run selftest",
            lang: "bash",
            code: `npx github:acoyfellow/scout selftest https://scout.customer0.dev/?mode=clean`
          }
        ],
        note: "Seeds unnamed button + missing alt (a11y:wcag), 2200px overflow (ui:matrix), javascript: link (sec:hygiene), and idle mutation storm (mem:leaks), cleaning up after each probe."
      },
      {
        id: "how-diff-live",
        title: "Catch only PR regressions with zero baseline noise (scout diff-live)",
        lead: "Runs production twice to auto-mask pre-existing and flaky findings, then sweeps the PR preview and reports only brand-new regressions and newly failing endpoints.",
        code: [
          {
            id: "how-difflive-cmd",
            label: "Differential preview vs prod",
            lang: "bash",
            code: `npx github:acoyfellow/scout diff-live \\
  https://prod.example.com \\
  https://pr-42.preview.example.com \\
  --pack fast --inject`
          }
        ]
      },
      {
        id: "how-ratchet",
        title: "Turn a runtime bug into a permanent 1ms guard (scout ratchet)",
        lead: "Synthesizes a permanent static guard or Spock invariant from a finding receipt and admits it only if it FAILS on pre-fix code and PASSES on post-fix code.",
        code: [
          {
            id: "how-ratchet-cmd",
            label: "Self-ratcheting admission gate",
            lang: "bash",
            code: `# 1. Runtime layer catches bug and writes .scout/findings/<id>.json
npx github:acoyfellow/scout sweep http://localhost:5173 --inject --layers sec:taint

# 2. Mechanically admit permanent guard into .scout/layers/ratchet.mjs
npx github:acoyfellow/scout ratchet <finding-id> --before before.ts --after after.ts

# 3. Every future sweep auto-loads ratchet:guards (~1ms)`
          }
        ]
      },
      {
        id: "spock-and-semguard",
        title: "Combine all 4 planes in one sweep",
        lead: "Run browser layers alongside Spock formal traces, Semguard static rules, and Mutant git-diff checks in a single ranked report.",
        code: [
          {
            id: "how-4plane",
            label: "Four-plane sweep",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep https://scout.customer0.dev/ \\
  --spock checkout.spock \\
  --spock-map checkout-map.mjs \\
  --semguard . \\
  --mutate . \\
  --mutate-test "npx vitest related --run" \\
  --agent`
          }
        ],
        note: "spec:spock, static:semguard, and mutate:diff are 0ms no-ops unless their flag is passed."
      },
      {
        id: "custom-layer",
        title: "Drop a custom project layer into .scout/layers/",
        lead: "Every .mjs file in .scout/layers/ exporting a ScoutLayer is auto-discovered by scout sweep.",
        code: [
          {
            id: "how-custom-layer",
            label: ".scout/layers/no-banner.mjs",
            lang: "ts",
            code: `export default {
  id: "app:no-stale-banner",
  kind: "bug",
  needs: ["dom"],
  run: async (ctx) => {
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
}`
          }
        ]
      },
      {
        id: "auth-previews",
        title: "Sweep authenticated previews without leaking secrets in argv",
        lead: "Pass Access tokens through environment variables, Playwright storage state, or an existing Chrome DevTools Protocol port.",
        code: [
          {
            id: "how-auth",
            label: "Authenticated sweep",
            lang: "bash",
            code: `# Env-var Cloudflare Access token (never appears in ps)
SCOUT_CF_ACCESS_TOKEN="$(cloudflared access token --app https://pr-42.example.com)" \\
  npx github:acoyfellow/scout sweep https://pr-42.example.com --inject --agent

# Or attach to an already-logged-in browser over CDP
npx github:acoyfellow/scout sweep https://pr-42.example.com --cdp http://127.0.0.1:9222 --inject

# Or reuse Playwright storage state
npx github:acoyfellow/scout sweep https://pr-42.example.com --storage-state auth.json --inject`
          }
        ]
      }
    ]
  },
  {
    id: "reference",
    label: "Reference",
    subtitle: "Information-oriented",
    summary: `Complete reference for all ${BUILTIN_LAYER_COUNT} built-in layers, layer packs, CLI commands, and MCP tools.`,
    articles: [
      {
        id: "ref-layers",
        title: `Built-in Layers (${BUILTIN_LAYER_COUNT})`,
        lead: "Select packs with --pack fast|deep|perf|bugs|a11y|chaos|agent|frontier|mutate|all or pick layers with --layers id1,id2.",
        table: {
          headers: ["Layer ID", "Plane", "Pack", "What it catches"],
          rows: LAYER_CATALOG.map((l) => [l.id, l.plane, l.packs.join(", "), l.summary])
        }
      },
      {
        id: "ref-cli",
        title: "CLI & MCP Reference",
        lead: "Every subcommand supports --json and exits 0 (pass), 1 (findings/regressions), or 2 (auth/transport error).",
        code: [
          {
            id: "ref-cli-cmd",
            label: "CLI Commands",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep <url> [--pack fast|deep|perf|bugs|a11y|chaos|agent|mutate] [--layers ...] [--spock File.spock] [--semguard dir] [--mutate dir --mutate-test cmd] [--inject] [--agent] [--json]
npx github:acoyfellow/scout verify <finding-id-or-json> [--inject] [--json]
npx github:acoyfellow/scout selftest <url> [--inject] [--json]
npx github:acoyfellow/scout diff-live <prod-url> <preview-url> [--pack fast|deep|a11y] [--layers ...] [--inject] [--json]
npx github:acoyfellow/scout ratchet <finding-id> --before <path> --after <path> [--json]
npx github:acoyfellow/scout bench <url> [--vs <baseline>] [--throttle cpu=4,net=fast3g] [--runs 3] [--inject] [--json]
npx github:acoyfellow/scout hunt <url> [--inject] [--auto] [--steps N] [--json]
npx github:acoyfellow/scout diff <baseline-url> <candidate-url> [--inject] [--auto] [--json]
npx github:acoyfellow/scout conform <url> [--spec File.tla] [--config File.cfg] [--json]
npx github:acoyfellow/scout mcp`
          }
        ]
      }
    ]
  },
  {
    id: "explanation",
    label: "Explanation",
    subtitle: "Understanding-oriented",
    summary: "Why Scout unifies four verification planes into a single self-ratcheting feedback loop for coding agents.",
    articles: [
      {
        id: "exp-four-planes",
        title: "Four planes that close into a self-ratcheting loop",
        lead: "Runtime finds real bugs. Static and formal remember them forever. Mutation audits that your tests and guards are not vacuous.",
        steps: [
          "1. Runtime plane (12 browser layers): catches real DOM leaks, race conditions, a11y gaps, XSS/agent-channel taint, WebMCP rug-pulls, jank, and bundle bloat on the live rendered app.",
          "2. Formal plane (spec:spock / WASM TLA+): proves state-machine invariants and diffs live traces against the model in milliseconds.",
          "3. Static plane (static:semguard + ratchet:guards): <1s AST/pattern rules that permanently block bug classes before code even runs.",
          "4. Mutation plane (mutate:diff via @mutant): mutates changed lines in your git diff to prove your tests actually constrain behavior — not just execute lines."
        ],
        note: "Mechanical admission rule: scout ratchet admits a synthesized guard ONLY if it fires on the pre-fix code and is silent on the post-fix code."
      }
    ]
  }
]
