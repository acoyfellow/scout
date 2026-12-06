export type DocsQuadrantId = "tutorial" | "howto" | "reference" | "explanation"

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
          "3. Re-check only that finding in ~2s with scout verify <id>."
        ],
        code: [
          {
            id: "tut-sweep",
            label: "Terminal",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep https://scout.customer0.dev/ --inject --agent
npx github:acoyfellow/scout verify f_ea213231

# Deep pass: adds 60fps scroll jank, click-to-paint INP, idle DOM culprit & offline chaos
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
    id: "howto",
    label: "How-to guides",
    subtitle: "Task-oriented",
    summary: "Practical recipes for Spock formal traces, Semguard static rules, custom repo layers, authenticated previews, and Worker middleware.",
    articles: [
      {
        id: "spock-and-semguard",
        title: "Combine runtime, formal (Spock), and static (Semguard) planes",
        lead: "Run browser layers alongside native Spock trace verification and Semguard static checks in a single ranked report.",
        code: [
          {
            id: "how-3plane",
            label: "Three-plane sweep",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep https://scout.customer0.dev/ \\
  --spock checkout.spock \\
  --spock-map checkout-map.mjs \\
  --semguard . \\
  --agent`
          }
        ],
        note: "Both spec:spock and static:semguard are 0ms no-ops unless --spock or --semguard is passed."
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
    summary: "Complete reference for CLI commands, all 10 built-in layers, MCP tools, and WebMCP browser tools.",
    articles: [
      {
        id: "ref-layers",
        title: "Built-in Layers (10)",
        lead: "Select packs with --pack fast|deep|perf|bugs|all or individual layers with --layers id1,id2.",
        table: {
          headers: ["Layer ID", "Pack", "What it measures"],
          rows: [
            ["cdp:coverage", "fast, perf, deep", "V8 byte-level unused JS/CSS per bundle (stable across content hashes)."],
            ["net:hygiene", "fast, perf, deep", "Missing compression, duplicate fetches, cache headers, cold-boot iframes."],
            ["ui:matrix", "fast, bugs, deep", "Desktop + mobile overflow, keyboard Tab traps, interactive menu layout shifts, console/page errors."],
            ["sec:hygiene", "fast, bugs, deep", "Deprecated CSP directives, missing security headers, unsafe links, DOM/storage secrets."],
            ["spec:spock", "fast, bugs, deep", "Native spock check + live JSONL spock trace verification (~130ms)."],
            ["static:semguard", "fast, bugs, deep", "Native semguard check --format json static rules mapped into Scout findings."],
            ["perf:frames", "perf, deep", "60fps requestAnimationFrame pacing during wheel scroll (p50/p95/max, dropped <30fps frames)."],
            ["perf:inp", "perf, deep", "Real click/type-to-double-rAF paint latency on visible controls."],
            ["mem:leaks", "bugs, deep", "True-idle DOM mutation storm with element+attribute culprit + 3-cycle post-GC leak check."],
            ["chaos:stream", "bugs, deep", "Offline/reconnect fault recovery check."]
          ]
        }
      },
      {
        id: "ref-cli",
        title: "CLI & MCP Reference",
        lead: "Every subcommand supports --json for structured output and exits 0 (pass), 1 (findings), or 2 (auth/transport error).",
        code: [
          {
            id: "ref-cli-cmd",
            label: "CLI Commands",
            lang: "bash",
            code: `npx github:acoyfellow/scout sweep <url> [--pack fast|deep|perf|bugs] [--layers ...] [--spock File.spock] [--semguard dir] [--inject] [--agent] [--json]
npx github:acoyfellow/scout verify <finding-id-or-json> [--inject] [--json]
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
    summary: "Why Scout combines static rules, formal state models, and live browser layers into one ranked feedback loop for agents.",
    articles: [
      {
        id: "exp-three-planes",
        title: "Three planes, zero overlap",
        lead: "Static analysis cannot catch a 743 mutations/sec rAF loop or a 402px menu wrap. Browser fuzzing cannot prove a code invariant across every branch. Scout unifies all three into one ranked finding format.",
        steps: [
          "Static plane (static:semguard): <1s AST/dataflow rules that ban bug patterns before code runs.",
          "Formal plane (spec:spock / WASM TLA+): proves state-machine invariants and diffs live traces against the spec in milliseconds.",
          "Runtime plane (8 browser layers): catches real DOM leaks, frame jank, click-to-paint INP, unused JS, and layout shifts on the live rendered app."
        ]
      }
    ]
  }
]
