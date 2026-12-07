import { Component, Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Layer } from "effect"
import { renderAcmeCloudMock } from "./AcmeCloudMock"
import type { DocsCodeBlock } from "./docs"
import { tokenizeJson, tokenizeTs, type CodeToken } from "./highlight"
import {
  BridgeSubscription,
  computePrices,
  CopyTextCmd,
  DEFAULT_SWEEP_LAYERS,
  docsPathForQuadrant,
  getLoadedDocs,
  INITIAL_ITEMS,
  initialModel,
  InitScout,
  LoadDocsCmd,
  RunPublicScanCmd,
  ScoutMessage,
  ScoutModel,
  syncLatestModel,
  type ScoutModelType
} from "./runtime"
import { RunSweepCmd, syncIdleStormLoop } from "./sweepDemo"

const ScoutDef = Html.component({
  name: "ScoutApp",
  model: ScoutModel,
  message: ScoutMessage
})

type H = Parameters<Parameters<typeof ScoutDef.fragment>[0]>[0]

const formatDollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`

const renderTokens = (h: H, tokens: readonly CodeToken[]) =>
  tokens.map((tok) => (tok.cls ? h.span.class(tok.cls).children(tok.text) : tok.text))

const CLI_SNIPPET = `npx github:acoyfellow/scout sweep https://scout.customer0.dev/ --inject --agent
npx github:acoyfellow/scout verify f_ea213231
npx github:acoyfellow/scout sweep https://scout.customer0.dev/ --inject --pack deep --agent
npx github:acoyfellow/scout sweep https://scout.customer0.dev/ --spock checkout.spock --semguard . --agent`

const MCP_SNIPPET = `{
  "mcpServers": {
    "scout": {
      "command": "npx",
      "args": ["-y", "github:acoyfellow/scout", "mcp"]
    }
  }
}`

const SKILL_SNIPPET = `# Give any coding agent the Scout playbook
curl -fsSL https://scout.customer0.dev/SKILL.md -o .agents/skills/scout/SKILL.md

# Or point an agent straight at machine-readable docs
https://scout.customer0.dev/llms.txt
https://scout.customer0.dev/SKILL.md`

const AUTH_SNIPPET = `# Authenticated preview (secrets stay in env, never argv)
SCOUT_CF_ACCESS_TOKEN="$(cloudflared access token --app https://pr-42.example.com)" \\
  npx github:acoyfellow/scout sweep https://pr-42.example.com --inject --agent

# Reuse an existing browser session via Chrome DevTools Protocol or storage state
npx github:acoyfellow/scout sweep https://pr-42.example.com --cdp http://127.0.0.1:9222 --inject
npx github:acoyfellow/scout sweep https://pr-42.example.com --storage-state auth.json --inject`

const DROP_IN_SNIPPET = `import { mountScoutDiagnostics } from "scout"

mountScoutDiagnostics({
  appName: "acme-checkout-preview",
  previewRef: "pr-42.acme-checkout.pages.dev",
  getState: () => store.snapshot(),
  reset: () => store.reset(),
  actions: [
    { name: "apply_coupon", description: "Apply promo", examples: [{ code: "SAVE50" }], run: ({ code }) => store.applyCoupon(code) },
    { name: "select_filter", description: "Filter add-ons", examples: [{ tag: "pro" }, { tag: "security" }], run: ({ tag }) => store.load(tag) },
    { name: "submit_checkout", description: "Submit order", examples: [{}], run: () => store.submit() }
  ]
})`

const renderHero = (h: H, model: ScoutModelType) =>
  h.section.class("mx-auto max-w-3xl pt-8 pb-6 text-center sm:pt-12 sm:pb-8").children(
    h.h2.class("text-balance text-3xl font-semibold leading-[1.08] tracking-[-0.035em] text-[#1a1614] sm:text-[44px]").children(
      "Catch UI bugs, leaks & slow paths in one sweep."
    ),
    h.p.class("mx-auto mt-3 max-w-xl text-balance text-sm leading-relaxed text-[#575049] sm:text-base").children(
      "Point Scout at any URL or PR preview. One run sweeps 19 layers across runtime browser, frontier DST/multi-tab, formal Spock/TLA+, Semguard, and @mutant."
    ),
    h.form
      .on("submit", () => ScoutMessage.SubmittedPublicScan())
      .class("mx-auto mt-6 flex max-w-xl flex-col gap-2 rounded-2xl border border-[#dfd6c7] bg-white p-2 shadow-sm sm:flex-row sm:items-center")
      .children(
        h.input
          .attr("type", "text")
          .attr("placeholder", "Scan any live URL (e.g. https://linear.app)")
          .attr("aria-label", "Public website URL to scan")
          .attr("data-testid", "public-scan-input")
          .prop("value", model.scanInput)
          .on("input", (p) => ScoutMessage.ChangedScanInput({ value: p.value }))
          .class("min-w-0 flex-1 bg-transparent px-3 py-2 font-mono text-xs text-[#1a1614] outline-none placeholder:text-[#78716c]"),
        h.button
          .attr("type", "submit")
          .attr("data-testid", "public-scan-submit")
          .prop("disabled", model.scanBusy)
          .class(
            "cursor-pointer whitespace-nowrap rounded-xl bg-[#1a1614] px-4 py-2.5 font-mono text-xs font-semibold text-[#faf7f2] transition hover:bg-[#c2410c] disabled:opacity-60"
          )
          .children(model.scanBusy ? "Scanning live..." : "Scan URL ->")
      ),
    model.scanError
      ? h.p.class("mt-2 font-mono text-xs text-[#b91c1c]").children(model.scanError)
      : h.p.class("mt-2 font-mono text-[11px] text-[#6e645b]").children(
          "Read-only passive sweep · cached shareable report + screenshot at /r/<host>"
        )
  )

const renderUnifiedDemoWidget = (h: H, model: ScoutModelType) => {
  const activeBugs = [
    model.bugSilentPayload,
    model.bugStaleRace,
    model.bugSwallowed500,
    model.bugDoubleSubmit,
    model.bugSerialWaterfall,
    model.bugMainThreadStall,
    model.bugIdleDomStorm
  ].filter(Boolean).length
  const timingById = new Map(model.sweepTimings.map((t) => [t.id, t]))
  const bugCount = model.sweepFindings.filter((f) => f.kind === "bug").length
  const perfCount = model.sweepFindings.filter((f) => f.kind === "perf").length
  const hasRun = model.sweepDurationMs !== null
  const ringFor = (ctrl: string) =>
    model.activeControl === ctrl ? " ring-2 ring-[#ea580c] ring-offset-2 ring-offset-white" : ""

  return h.section
    .attr("id", "demo")
    .class("mx-auto max-w-3xl overflow-hidden rounded-2xl border border-[#dfd6c7] bg-white shadow-[0_14px_42px_-24px_rgba(26,22,20,0.24)]")
    .children(
      h.div.class("flex flex-wrap items-center justify-between gap-3 border-b border-[#e5ddd0] bg-[#1a1614] px-5 py-3 text-white").children(
        h.div.class("flex min-w-0 items-center gap-2.5 font-mono text-xs").children(
          h.span.class("rounded bg-[#c2410c] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white").children("Scout"),
          h.span.class("truncate text-[#d6d3d1]").children("inspecting target preview"),
          h.span
            .class(
              `rounded-full px-2 py-0.5 text-[10px] font-medium ${
                activeBugs === 0 ? "bg-[#166534]/40 text-[#86efac]" : "bg-[#ea580c]/25 text-[#fdba74]"
              }`
            )
            .children(activeBugs === 0 ? "0 bugs" : `${activeBugs} bugs planted`)
        ),
        h.div.class("flex items-center gap-2").children(
          h.button
            .attr("type", "button")
            .attr("data-testid", "toggle-all-bugs")
            .on("click", ScoutMessage.SetAllBugs({ enabled: activeBugs === 0 }))
            .class(
              "cursor-pointer rounded-lg border border-[#3a3531] bg-[#26221f] px-3 py-1.5 font-mono text-xs text-[#e7e5e4] transition hover:border-[#78716c] hover:text-white"
            )
            .children(activeBugs === 0 ? "Plant bugs" : "Fix all"),
          h.button
            .attr("type", "button")
            .attr("data-testid", "run-sweep")
            .on("click", ScoutMessage.ClickedRunSweep())
            .class(
              "cursor-pointer rounded-lg bg-[#c2410c] px-4 py-1.5 font-mono text-xs font-semibold text-white shadow-sm transition hover:bg-[#9a3412]"
            )
            .children(model.isRunningSweep ? "Running Scout..." : "▶ Run Scout")
        )
      ),
      model.liveBanner
        ? h.div
            .attr("data-testid", "live-banner")
            .class("flex items-center gap-2 border-b border-[#fed7aa] bg-[#fff7ed] px-5 py-2 font-mono text-[11px] text-[#9a3412]")
            .children(
              h.span.class("inline-block h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[#ea580c]").children(),
              h.span.class("truncate").children(model.liveBanner)
            )
        : h.span.class("hidden").children(),
      renderAcmeCloudMock(h, model, formatDollars, ringFor, activeBugs),
      h.div.class("space-y-4 p-5").children(
        h.div.class("flex flex-wrap items-center gap-1.5").children(
          ...DEFAULT_SWEEP_LAYERS.map((layerId) => {
            const active = model.sweepEnabledLayers.includes(layerId)
            const t = timingById.get(layerId)
            const badge = t ? ` · ${t.findingsCount}/${t.durationMs}ms` : ""
            return h.button
              .key(layerId)
              .attr("type", "button")
              .attr("data-testid", `layer-toggle-${layerId}`)
              .on("click", ScoutMessage.ToggledSweepLayer({ layerId }))
              .class(
                `cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-[11px] transition ${
                  !active
                    ? "border-[#e5ddd0] bg-[#faf7f2] text-[#575049]"
                    : t && t.findingsCount > 0
                      ? "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
                      : t
                        ? "border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]"
                        : "border-[#1a1614] bg-[#1a1614] text-white"
                }`
              )
              .children(`${active ? "●" : "○"} ${layerId}${badge}`)
          })
        ),
        !hasRun
          ? h.div.class("font-mono text-[11px] text-[#78716c]").children(
              "Try Acme Cloud above or hit ▶ Run Scout to watch all 6 layers attack this target site live."
            )
          : model.sweepFindings.length === 0
            ? h.div
                .attr("data-testid", "sweep-pass")
                .class("flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] px-4 py-4 font-mono text-xs text-[#166534]")
                .children(
                  h.span.children(
                    `PASS — 0 findings across ${model.sweepTimings.length} layers (${model.sweepDurationMs}ms).`
                  ),
                  h.span.class("text-[11px] text-[#15803d]").children(
                    `${model.sweepStatesExplored} live states · ${model.sweepWasmStates} TLA+ states`
                  )
                )
            : h.div.class("space-y-2.5").children(
                h.div.class("flex items-center justify-between font-mono text-[11px] text-[#78716c]").children(
                  h.span.children(
                    `${model.sweepFindings.length} findings ranked by impact (${bugCount} bugs · ${perfCount} perf)`
                  ),
                  h.span.children("click Fix & verify on any row")
                ),
                ...model.sweepFindings.map((f) => {
                  const isCrit = f.severity === "critical"
                  return h.div
                    .key(f.id)
                    .class(
                      `rounded-xl border p-3.5 font-mono text-[11px] ${
                        isCrit ? "border-[#fca5a5] bg-[#fef2f2]/70" : "border-[#efe8dc] bg-[#faf7f2]/70"
                      }`
                    )
                    .children(
                      h.div.class("flex flex-wrap items-start justify-between gap-3 sm:flex-nowrap").children(
                        h.div.class("min-w-0 space-y-1").children(
                          h.div.class("flex flex-wrap items-center gap-1.5").children(
                            h.span
                              .class(
                                `rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                  isCrit
                                    ? "bg-[#b91c1c] text-white"
                                    : f.kind === "bug"
                                      ? "bg-[#fee2e2] text-[#b91c1c]"
                                      : "bg-[#ffedd5] text-[#9a3412]"
                                }`
                              )
                              .children(`${f.severity}/${f.kind}`),
                            h.span.class("font-semibold text-[#c2410c]").children(f.layer),
                            h.span.class("text-[10px] text-[#8a7f74]").children(`score=${f.impactScore}`)
                          ),
                          h.div.class("font-semibold text-[#1a1614]").children(f.title),
                          h.div.class("break-words text-[10.5px] text-[#575049]").children(`where: ${f.attribution}`),
                          h.div.class("break-words text-[10.5px] text-[#78716c]").children(`why: ${f.detail}`),
                          h.div.class("text-[10px] text-[#8a7f74]").children(`check: scout verify ${f.id}`)
                        ),
                        f.fixBug
                          ? h.button
                              .attr("type", "button")
                              .attr("data-testid", `fix-sweep-${f.fixBug}`)
                              .on("click", ScoutMessage.ClickedFixSweepFinding({ bug: f.fixBug }))
                              .class(
                                "shrink-0 cursor-pointer rounded-lg bg-[#1a1614] px-3 py-1.5 text-[11px] font-medium text-white transition hover:bg-[#332c28]"
                              )
                              .children("Fix & verify")
                          : h.span.class("hidden").children()
                      )
                    )
                })
              )
      ),
      h.div.class("border-t border-[#efe8dc] bg-[#fcfaf7] px-5 py-3").children(
        h.div.class("flex flex-wrap items-center justify-between gap-3 font-mono text-[11px]").children(
          h.div.class("flex flex-wrap items-center gap-4").children(
            h.button
              .attr("type", "button")
              .attr("data-testid", "toggle-bug-drawer")
              .on("click", ScoutMessage.ToggledDisclosure({ panel: "bugs" }))
              .class("cursor-pointer py-1.5 text-[#575049] transition hover:text-[#1a1614]")
              .children(model.showBugDrawer ? `Planted bugs (${activeBugs}/7) ▴` : `Planted bugs (${activeBugs}/7) ▾`),
            h.button
              .attr("type", "button")
              .attr("data-testid", "toggle-wire-drawer")
              .on("click", ScoutMessage.ToggledDisclosure({ panel: "wire" }))
              .class("cursor-pointer py-1.5 text-[#575049] transition hover:text-[#1a1614]")
              .children(
                model.showWireDrawer
                  ? `WebMCP wire (${model.wireCallCount}) ▴`
                  : `WebMCP wire (${model.wireCallCount}) ▾`
              )
          ),
          h.span.class("text-[10.5px] text-[#8a7f74]").children("CLI adds native Spock + Semguard")
        ),
        model.showBugDrawer
          ? h.div.class("mt-3 flex flex-wrap gap-1.5 border-t border-[#efe8dc] pt-3").children(
              ...(
                [
                  ["silentPayload", "Silent payload", model.bugSilentPayload],
                  ["staleRace", "Stale race", model.bugStaleRace],
                  ["swallowed500", "Swallowed 500", model.bugSwallowed500],
                  ["doubleSubmit", "Double submit", model.bugDoubleSubmit],
                  ["serialWaterfall", "Serial waterfall", model.bugSerialWaterfall],
                  ["mainThreadStall", "Main-thread stall", model.bugMainThreadStall],
                  ["idleDomStorm", "Idle DOM storm", model.bugIdleDomStorm]
                ] as const
              ).map(([bugKey, label, on]) =>
                h.button
                  .key(bugKey)
                  .attr("type", "button")
                  .on("click", ScoutMessage.ToggledBug({ bug: bugKey }))
                  .class(
                    `cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-[11px] transition ${
                      on
                        ? "border-[#fed7aa] bg-[#fff7ed] text-[#c2410c]"
                        : "border-[#e5ddd0] bg-white text-[#78716c]"
                    }`
                  )
                  .children(`${on ? "●" : "○"} ${label}`)
              )
            )
          : h.span.class("hidden").children(),
        model.showWireDrawer
          ? h.div.class("mt-3 border-t border-[#efe8dc] pt-3").children(
              model.wireLogs.length === 0
                ? h.div.class("font-mono text-[11px] text-[#8a7f74]").children("Hit ▶ Run Scout to stream live WebMCP tool calls.")
                : h.div
                    .class("max-h-[160px] space-y-1 overflow-auto rounded-xl bg-[#141312] p-3 font-mono text-[10.5px] leading-5")
                    .children(
                      ...model.wireLogs.slice(0, 12).map((row) =>
                        h.div.key(String(row.id)).class("flex flex-wrap items-center gap-2 text-[#faf7f2]").children(
                          h.span.class("text-[#fdba74]").children(row.tool),
                          h.span.class("truncate text-[#a8a29e]").children(row.inputSummary),
                          h.span.class("text-[#86efac]").children(`→ ${row.outputSummary}`),
                          row.redacted
                            ? h.span.class("rounded bg-[#dc2626]/25 px-1.5 text-[9.5px] text-[#fca5a5]").children("[REDACTED]")
                            : h.span.class("hidden").children(),
                          h.span.class("ml-auto text-[#78716c]").children(`${row.durationMs}ms`)
                        )
                      )
                    )
            )
          : h.span.class("hidden").children()
      )
    )
}

const renderConnectAgentCard = (h: H, model: ScoutModelType) => {
  const tabs = [
    { id: "cli" as const, label: "CLI", subtitle: "Zero-install via npx github:acoyfellow/scout · --agent or --json", code: CLI_SNIPPET, lang: "bash" as const },
    { id: "mcp" as const, label: "MCP", subtitle: "Stdio JSON-RPC 2.0 · scout_sweep, scout_verify, scout_bench, scout_hunt", code: MCP_SNIPPET, lang: "json" as const },
    { id: "skill" as const, label: "Skill / llms.txt", subtitle: "Drop-in agent instructions at /SKILL.md and /llms.txt", code: SKILL_SNIPPET, lang: "bash" as const },
    { id: "auth" as const, label: "Auth & Browser", subtitle: "Env-var Access tokens, --storage-state, or --cdp", code: AUTH_SNIPPET, lang: "bash" as const }
  ]
  const current = tabs.find((t) => t.id === model.connectTab) ?? tabs[0]!

  return h.section
    .attr("id", "connect")
    .class("mx-auto max-w-3xl overflow-hidden rounded-2xl border border-[#e5ddd0] bg-white")
    .children(
      h.div.class("border-b border-[#efe8dc] bg-[#fcfaf7] px-5 py-3.5").children(
        h.div.class("flex flex-wrap items-center justify-between gap-3").children(
          h.h3.class("text-sm font-semibold text-[#1a1614]").children("Connect an agent"),
          h.div.class("inline-flex flex-wrap rounded-lg border border-[#e5ddd0] bg-white p-0.5 font-mono text-[11px]").children(
            ...tabs.map((t) =>
              h.button
                .key(t.id)
                .attr("type", "button")
                .attr("data-testid", `connect-${t.id}`)
                .on("click", ScoutMessage.SelectedConnectTab({ tab: t.id }))
                .class(
                  `cursor-pointer rounded-md px-2.5 py-1 transition ${
                    model.connectTab === t.id
                      ? "bg-[#1a1614] font-medium text-white"
                      : "text-[#575049] hover:text-[#1a1614]"
                  }`
                )
                .children(t.label)
            )
          )
        ),
        h.p.class("mt-1.5 font-mono text-[11px] text-[#78716c]").children(current.subtitle)
      ),
      h.div.class("bg-[#141312]").children(
        h.div.class("flex items-center justify-between border-b border-[#24201e] px-4 py-2 font-mono text-[10.5px]").children(
          h.span.class("text-[#8a7f74]").children(
            current.id === "mcp" ? "mcp.json" : current.id === "cli" ? "shell" : current.id === "skill" ? "agent skill" : "auth"
          ),
          h.button
            .attr("type", "button")
            .attr("data-testid", "copy-connect")
            .on("click", ScoutMessage.ClickedCopy({ key: `connect-${current.id}`, text: current.code }))
            .class(
              "cursor-pointer rounded-md border border-[#2a2623] bg-[#1f1c1a] px-2.5 py-1 text-[#d6d3d1] transition hover:border-[#57534e] hover:text-white"
            )
            .children(model.copiedKey === `connect-${current.id}` ? "Copied" : "Copy")
        ),
        h.pre
          .class("min-h-[156px] overflow-x-auto px-4 py-3.5 font-mono text-xs leading-6 text-[#faf7f2]")
          .children(...(current.lang === "json" ? renderTokens(h, tokenizeJson(current.code)) : [current.code]))
      ),
      h.div.class("grid gap-3 border-t border-[#efe8dc] bg-[#fcfaf7] px-5 py-3.5 font-mono text-[11px] sm:grid-cols-4").children(
        h.div.children(
          h.div.class("text-[10px] uppercase tracking-wider text-[#8a7f74]").children("Output"),
          h.div.class("mt-0.5 text-[#1a1614]").children("--agent · --json")
        ),
        h.div.children(
          h.div.class("text-[10px] uppercase tracking-wider text-[#8a7f74]").children("Exit codes"),
          h.div.class("mt-0.5 text-[#1a1614]").children("0 ok · 1 bug · 2 auth")
        ),
        h.div.children(
          h.div.class("text-[10px] uppercase tracking-wider text-[#8a7f74]").children("Receipts"),
          h.div.class("mt-0.5 text-[#1a1614]").children(".scout/findings/*.json")
        ),
        h.div.children(
          h.div.class("text-[10px] uppercase tracking-wider text-[#8a7f74]").children("Layers"),
          h.div.class("mt-0.5 text-[#1a1614]").children("15 built-in + custom")
        )
      )
    )
}

const renderWorkflow = (h: H) => {
  const steps = [
    {
      num: "01",
      title: "Zero-install or wrap once",
      body: "Run with --inject on any URL, or add maybeInjectScoutPreview to your preview Worker."
    },
    {
      num: "02",
      title: "Sweep all three planes",
      body: "Combine runtime layers, formal Spock traces, and static Semguard checks in one run."
    },
    {
      num: "03",
      title: "Fix & verify in ~2s",
      body: "Every finding writes a receipt in .scout/findings/<id>.json for surgical scout verify loops."
    }
  ]

  return h.section.class("grid gap-8 border-t border-[#e5ddd0] py-10 md:grid-cols-3").children(
    ...steps.map((s) =>
      h.div.key(s.num).class("space-y-1.5").children(
        h.div.class("font-mono text-xs text-[#c2410c]").children(s.num),
        h.h3.class("text-sm font-semibold text-[#1a1614]").children(s.title),
        h.p.class("text-sm leading-relaxed text-[#78716c]").children(s.body)
      )
    )
  )
}

const renderFooterDrawer = (h: H, model: ScoutModelType) =>
  h.footer.class("border-t border-[#ebe3d7] pt-5").children(
    h.div.class("flex flex-wrap items-center justify-between gap-3 font-mono text-xs").children(
      h.button
        .attr("type", "button")
        .on("click", ScoutMessage.ToggledDisclosure({ panel: "sdk" }))
        .class("cursor-pointer py-1.5 text-[#575049] transition hover:text-[#1a1614]")
        .children(model.showSdkDrawer ? "Drop-in SDK ▴" : "Drop-in SDK ▾"),
      model.showSdkDrawer
        ? h.button
            .attr("type", "button")
            .on("click", ScoutMessage.ClickedCopy({ key: "sdk", text: DROP_IN_SNIPPET }))
            .class("cursor-pointer py-1.5 text-[#575049] transition hover:text-[#1a1614]")
            .children(model.copiedKey === "sdk" ? "Copied" : "Copy")
        : h.button
            .attr("type", "button")
            .on("click", ScoutMessage.SwitchedPageView({ view: "docs" }))
            .class("cursor-pointer py-1.5 text-[#c2410c] transition hover:underline")
            .children("Read the docs →")
    ),
    model.showSdkDrawer
      ? h.pre
          .class("mt-3 overflow-x-auto rounded-xl bg-[#141312] p-4 font-mono text-xs leading-6 text-[#faf7f2]")
          .children(...renderTokens(h, tokenizeTs(DROP_IN_SNIPPET)))
      : h.span.class("hidden").children()
  )

const renderDocsCodeBlock = (h: H, block: DocsCodeBlock, copiedKey: string | null) =>
  h.div.key(block.id).class("overflow-hidden rounded-xl border border-[#2a2623] bg-[#141312]").children(
    h.div.class("flex items-center justify-between border-b border-[#2a2623] px-3.5 py-2 font-mono text-[11px]").children(
      h.span.class("text-[#a8a29e]").children(block.label),
      h.button
        .attr("type", "button")
        .on("click", ScoutMessage.ClickedCopy({ key: block.id, text: block.code }))
        .class("cursor-pointer text-[#a8a29e] transition hover:text-white")
        .children(copiedKey === block.id ? "Copied" : "Copy")
    ),
    h.pre
      .class("overflow-x-auto p-3.5 font-mono text-[11.5px] leading-6 text-[#faf7f2]")
      .children(
        ...(block.lang === "ts"
          ? renderTokens(h, tokenizeTs(block.code))
          : block.lang === "json"
            ? renderTokens(h, tokenizeJson(block.code))
            : [block.code])
      )
  )

const PLANE_TABS: readonly {
  readonly id: "all" | "runtime" | "frontier" | "formal" | "static" | "mutation"
  readonly label: string
}[] = [
  { id: "all", label: "All" },
  { id: "runtime", label: "Runtime" },
  { id: "frontier", label: "Frontier" },
  { id: "formal", label: "Formal" },
  { id: "static", label: "Static" },
  { id: "mutation", label: "Mutation" }
]

const planeBadgeClass = (plane: string) =>
  plane === "frontier"
    ? "bg-[#fff4eb] text-[#c2410c] ring-1 ring-[#f4c6a8]"
    : plane === "formal"
      ? "bg-[#f3f0ff] text-[#5b21b6] ring-1 ring-[#ddd6fe]"
      : plane === "static"
        ? "bg-[#eff6ff] text-[#1d4ed8] ring-1 ring-[#bfdbfe]"
        : plane === "mutation"
          ? "bg-[#fef2f2] text-[#b91c1c] ring-1 ring-[#fecaca]"
          : "bg-[#f5f0e7] text-[#44403c] ring-1 ring-[#e5ddd0]"

const renderDocsPage = (h: H, model: ScoutModelType) => {
  const docsMod = getLoadedDocs()
  if (!docsMod) {
    return h.div.class("py-12 text-center font-mono text-xs text-[#78716c]").children("Loading documentation...")
  }
  const active = docsMod.DOCS_QUADRANTS.find((q) => q.id === model.docsQuadrant) ?? docsMod.DOCS_QUADRANTS[0]!
  const isLayers = active.id === "layers"
  const layerMetaMap = new Map(
    active.articles.map((a) => [a.id, isLayers ? docsMod.classifyLayerArticle(a) : null] as const)
  )
  const planeCounts: Record<string, number> = { all: active.articles.length, runtime: 0, frontier: 0, formal: 0, static: 0, mutation: 0 }
  for (const meta of layerMetaMap.values()) {
    if (meta) planeCounts[meta.plane] = (planeCounts[meta.plane] ?? 0) + 1
  }
  const visibleArticles =
    isLayers && model.docsPlaneFilter !== "all"
      ? active.articles.filter((a) => layerMetaMap.get(a.id)?.plane === model.docsPlaneFilter)
      : active.articles

  const currentIndex = docsMod.DOCS_QUADRANTS.findIndex((q) => q.id === active.id)
  const prevQuad = currentIndex > 0 ? docsMod.DOCS_QUADRANTS[currentIndex - 1] : null
  const nextQuad =
    currentIndex >= 0 && currentIndex < docsMod.DOCS_QUADRANTS.length - 1
      ? docsMod.DOCS_QUADRANTS[currentIndex + 1]
      : null

  return h.div.class("grid gap-8 lg:grid-cols-[232px_minmax(0,1fr)]").children(
    h.aside.class("space-y-4 lg:sticky lg:top-8 lg:self-start").children(
      h.div.class("space-y-1.5").children(
        h.div.class("px-3 pb-1 font-mono text-[10.5px] uppercase tracking-wider text-[#6e645b]").children("Documentation"),
        ...docsMod.DOCS_QUADRANTS.map((q) =>
          h.button
            .key(q.id)
            .attr("type", "button")
            .attr("data-testid", `docs-tab-${q.id}`)
            .on("click", ScoutMessage.SelectedDocsQuadrant({ quadrant: q.id }))
            .class(
              `block w-full cursor-pointer rounded-xl px-3 py-2 text-left transition ${
                model.docsQuadrant === q.id
                  ? "bg-white font-medium text-[#1a1614] ring-1 ring-[#e5ddd0]"
                  : "text-[#575049] hover:bg-white/60 hover:text-[#1a1614]"
              }`
            )
            .children(
              h.div.class("text-sm").children(q.label),
              h.div.class("mt-0.5 font-mono text-[10.5px] text-[#6e645b]").children(q.subtitle)
            )
        )
      ),
      h.div.class("hidden rounded-xl border border-[#ebe3d7] bg-white/70 p-3 lg:block").children(
        h.div.class("pb-2 font-mono text-[10px] uppercase tracking-wider text-[#6e645b]").children("On this page"),
        h.ul.class("max-h-[46vh] space-y-1 overflow-y-auto pr-1").children(
          ...visibleArticles.map((article) => {
            const meta = layerMetaMap.get(article.id)
            return h.li.key(article.id).children(
              h.a
                .attr("href", `#${article.id}`)
                .class("block truncate rounded-md px-2 py-1 font-mono text-[11px] text-[#575049] transition hover:bg-[#f5efe6] hover:text-[#1a1614]")
                .children(meta ? meta.layerId : article.title)
            )
          })
        )
      ),
      h.div.class("pt-1").children(
        h.button
          .attr("type", "button")
          .on("click", ScoutMessage.SwitchedPageView({ view: "arena" }))
          .class("cursor-pointer px-3 py-1.5 font-mono text-xs text-[#c2410c] transition hover:text-[#9a3412]")
          .children("← Back to demo")
      )
    ),
    h.div.class("min-w-0 space-y-5").children(
      h.div.class("border-b border-[#ebe3d7] pb-5").children(
        h.div.class("font-mono text-[11px] uppercase tracking-wider text-[#c2410c]").children(
          `${active.label} · ${active.subtitle}`
        ),
        h.p.class("mt-2 max-w-2xl text-sm leading-6 text-[#575049]").children(active.summary),
        isLayers
          ? h.div.class("mt-4 flex flex-wrap gap-1.5").children(
              ...PLANE_TABS.map((tab) =>
                h.button
                  .key(tab.id)
                  .attr("type", "button")
                  .attr("data-testid", `docs-plane-${tab.id}`)
                  .on("click", ScoutMessage.SelectedDocsPlane({ plane: tab.id }))
                  .class(
                    `cursor-pointer rounded-lg px-3 py-1.5 font-mono text-xs transition ${
                      model.docsPlaneFilter === tab.id
                        ? "bg-[#1a1614] font-medium text-[#faf7f2]"
                        : "bg-white text-[#575049] ring-1 ring-[#e5ddd0] hover:text-[#1a1614]"
                    }`
                  )
                  .children(`${tab.label} (${planeCounts[tab.id] ?? 0})`)
              )
            )
          : h.span.class("hidden").children()
      ),
      isLayers
        ? h.div.class("overflow-x-auto rounded-2xl border border-[#e5ddd0] bg-white").children(
            h.table.class("w-full border-collapse text-left text-xs").children(
              h.thead.class("bg-[#faf7f2] font-mono text-[10.5px] uppercase tracking-wider text-[#6e645b]").children(
                h.tr.children(
                  h.th.class("border-b border-[#ebe3d7] px-3.5 py-2.5 font-medium").children("Layer"),
                  h.th.class("border-b border-[#ebe3d7] px-3.5 py-2.5 font-medium").children("Plane"),
                  h.th.class("border-b border-[#ebe3d7] px-3.5 py-2.5 font-medium").children("Packs"),
                  h.th.class("border-b border-[#ebe3d7] px-3.5 py-2.5 font-medium").children("What it catches")
                )
              ),
              h.tbody.class("divide-y divide-[#f2ece2]").children(
                ...visibleArticles.map((article) => {
                  const meta = layerMetaMap.get(article.id)
                  return h.tr.key(`idx-${article.id}`).class("transition hover:bg-[#faf7f2]/70").children(
                    h.td.class("whitespace-nowrap px-3.5 py-2 font-mono font-medium").children(
                      h.a
                        .attr("href", `#${article.id}`)
                        .class("text-[#1a1614] underline-offset-2 hover:text-[#c2410c] hover:underline")
                        .children(meta?.layerId ?? article.id)
                    ),
                    h.td.class("whitespace-nowrap px-3.5 py-2").children(
                      h.span
                        .class(`inline-flex rounded-md px-2 py-0.5 font-mono text-[10.5px] ${planeBadgeClass(meta?.plane ?? "runtime")}`)
                        .children(meta?.planeLabel ?? "Runtime")
                    ),
                    h.td.class("whitespace-nowrap px-3.5 py-2 font-mono text-[11px] text-[#575049]").children(
                      meta?.packs.join(", ") ?? ""
                    ),
                    h.td.class("px-3.5 py-2 text-[#2f2a26]").children(meta?.shortTitle ?? article.title)
                  )
                })
              )
            )
          )
        : h.span.class("hidden").children(),
      ...visibleArticles.map((article) => {
        const meta = layerMetaMap.get(article.id)
        return h.article
          .key(article.id)
          .attr("id", article.id)
          .class("scroll-mt-8 space-y-3.5 rounded-2xl border border-[#e5ddd0] bg-white p-5 sm:p-6")
          .children(
            h.div.children(
              meta
                ? h.div.class("flex flex-wrap items-center gap-2").children(
                    h.span
                      .class(`inline-flex rounded-md px-2 py-0.5 font-mono text-[10.5px] font-medium ${planeBadgeClass(meta.plane)}`)
                      .children(meta.planeLabel),
                    h.span.class("font-mono text-sm font-semibold text-[#1a1614]").children(meta.layerId),
                    ...meta.packs.map((pk) =>
                      h.span
                        .key(pk)
                        .class("rounded-md bg-[#faf7f2] px-1.5 py-0.5 font-mono text-[10.5px] text-[#575049] ring-1 ring-[#ebe3d7]")
                        .children(pk)
                    )
                  )
                : h.span.class("hidden").children(),
              h.h2
                .class(`${meta ? "mt-2 text-base" : "text-lg"} font-semibold tracking-tight text-[#1a1614]`)
                .children(meta ? meta.shortTitle : article.title),
              h.p.class("mt-1 text-sm leading-6 text-[#575049]").children(article.lead)
            ),
            article.steps
              ? h.ol.class("space-y-1.5 text-sm leading-6 text-[#2f2a26]").children(
                  ...article.steps.map((step, i) =>
                    h.li.key(String(i)).class("rounded-lg bg-[#faf7f2] px-3.5 py-2").children(step)
                  )
                )
              : h.span.class("hidden").children(),
            article.table
              ? h.div.class("overflow-x-auto rounded-xl border border-[#efe8dc]").children(
                  h.table.class("w-full border-collapse text-left text-xs").children(
                    h.thead.class("bg-[#faf7f2] font-mono text-[11px] text-[#78716c]").children(
                      h.tr.children(
                        ...article.table.headers.map((head) =>
                          h.th.key(head).class("border-b border-[#efe8dc] px-3.5 py-2.5 font-medium").children(head)
                        )
                      )
                    ),
                    h.tbody.class("divide-y divide-[#f2ece2] text-[#2f2a26]").children(
                      ...article.table.rows.map((row, idx) =>
                        h.tr.key(String(idx)).children(
                          ...row.map((cell, cIdx) =>
                            h.td
                              .key(String(cIdx))
                              .class(`px-3.5 py-2.5 align-top ${cIdx === 0 ? "font-mono font-medium text-[#1a1614]" : ""}`)
                              .children(cell)
                          )
                        )
                      )
                    )
                  )
                )
              : h.span.class("hidden").children(),
            article.code
              ? h.div.class("space-y-3").children(
                  ...article.code.map((block) => renderDocsCodeBlock(h, block, model.copiedKey))
                )
              : h.span.class("hidden").children(),
            article.note
              ? h.div.class("rounded-xl border border-[#fed7aa] bg-[#fff7ed] px-4 py-3 text-xs leading-5 text-[#9a3412]").children(
                  article.note
                )
              : h.span.class("hidden").children()
          )
      }),
      h.nav
        .attr("aria-label", "Docs section navigation")
        .class("grid grid-cols-1 gap-3 pt-4 sm:grid-cols-2")
        .children(
          prevQuad
            ? h.a
                .attr("href", docsPathForQuadrant(prevQuad.id))
                .class(
                  "group flex flex-col items-start rounded-2xl border border-[#e5ddd0] bg-white px-5 py-4 transition hover:border-[#c2410c] hover:bg-[#fffaf5]"
                )
                .children(
                  h.span.class("font-mono text-[11px] uppercase tracking-[0.12em] text-[#78716c]").children("← Previous"),
                  h.span.class("mt-1 text-sm font-semibold text-[#1a1614] group-hover:text-[#c2410c]").children(prevQuad.label),
                  h.span.class("mt-0.5 text-xs text-[#6e645b]").children(prevQuad.subtitle)
                )
            : h.div.class("hidden sm:block").children(),
          nextQuad
            ? h.a
                .attr("href", docsPathForQuadrant(nextQuad.id))
                .class(
                  "group flex flex-col items-end rounded-2xl border border-[#e5ddd0] bg-white px-5 py-4 text-right transition hover:border-[#c2410c] hover:bg-[#fffaf5]"
                )
                .children(
                  h.span.class("font-mono text-[11px] uppercase tracking-[0.12em] text-[#78716c]").children("Next →"),
                  h.span.class("mt-1 text-sm font-semibold text-[#1a1614] group-hover:text-[#c2410c]").children(nextQuad.label),
                  h.span.class("mt-0.5 text-xs text-[#6e645b]").children(nextQuad.subtitle)
                )
            : h.div.class("hidden sm:block").children()
        )
    )
  )
}

const ScoutAppBase = ScoutDef.make({
  init: ($) => {
    const model = initialModel()
    syncLatestModel(model)
    syncIdleStormLoop(false)
    return $.set(model).run(InitScout.make({}))
  },

  subscriptions: () => [BridgeSubscription],

  head: () => [Head.title("scout — Catch UI bugs, leaks & slow paths in one sweep.")],

  update: {
    ScoutReady: ($) => $,

    DocsReady: ($) => {
      if (typeof window !== "undefined") {
        window.scrollTo({ top: 0, left: 0, behavior: "instant" })
      }
      const next = $.evolve({ docsLoaded: true })
      syncLatestModel(next.model)
      return next
    },

    SwitchedPageView: ($, { view }) => {
      if (typeof window !== "undefined") {
        const target = view === "docs" ? "/docs" : "/"
        if (window.location.pathname !== target) window.history.pushState({}, "", target)
        document.title =
          view === "docs"
            ? "Docs (19 layers) — scout 4-plane verification engine"
            : "scout — 4-plane verification engine for AI agents"
        const canonical = document.querySelector('link[rel="canonical"]')
        if (canonical) {
          canonical.setAttribute("href", view === "docs" ? "https://scout.customer0.dev/docs" : "https://scout.customer0.dev/")
        }
        window.scrollTo({ top: 0, left: 0, behavior: "instant" })
        requestAnimationFrame(() => window.scrollTo({ top: 0, left: 0, behavior: "instant" }))
      }
      const next = $.evolve({ pageView: view })
      syncLatestModel(next.model)
      syncIdleStormLoop(false)
      return view === "docs" && !getLoadedDocs() ? next.run(LoadDocsCmd.make({})) : next
    },

    ChangedScanInput: ($, { value }) => $.evolve({ scanInput: value, scanError: null }),

    SubmittedPublicScan: ($) => {
      const target = $.model.scanInput.trim()
      if (!target || $.model.scanBusy) return $
      return $.evolve({ scanBusy: true, scanError: null }).run(RunPublicScanCmd.make({ url: target }))
    },

    PublicScanFailed: ($, { error }) => $.evolve({ scanBusy: false, scanError: error }),

    SelectedDocsQuadrant: ($, { quadrant }) => {
      if (typeof window !== "undefined") {
        const nextPath = docsPathForQuadrant(quadrant)
        if (window.location.pathname !== nextPath) {
          window.history.pushState({}, "", nextPath)
        }
        const canonical = document.querySelector('link[rel="canonical"]')
        if (canonical) {
          canonical.setAttribute("href", `https://scout.customer0.dev${nextPath}`)
        }
        window.scrollTo({ top: 0, left: 0, behavior: "instant" })
        requestAnimationFrame(() => window.scrollTo({ top: 0, left: 0, behavior: "instant" }))
      }
      const next = $.evolve({ docsQuadrant: quadrant, docsPlaneFilter: "all" })
      syncLatestModel(next.model)
      return next
    },

    SelectedDocsPlane: ($, { plane }) => {
      const next = $.evolve({ docsPlaneFilter: plane })
      syncLatestModel(next.model)
      return next
    },

    ToggledBug: ($, { bug }) => {
      const bugSilentPayload = bug === "silentPayload" ? !$.model.bugSilentPayload : $.model.bugSilentPayload
      const bugStaleRace = bug === "staleRace" ? !$.model.bugStaleRace : $.model.bugStaleRace
      const bugSwallowed500 = bug === "swallowed500" ? !$.model.bugSwallowed500 : $.model.bugSwallowed500
      const bugDoubleSubmit = bug === "doubleSubmit" ? !$.model.bugDoubleSubmit : $.model.bugDoubleSubmit
      const bugSerialWaterfall = bug === "serialWaterfall" ? !$.model.bugSerialWaterfall : $.model.bugSerialWaterfall
      const bugMainThreadStall = bug === "mainThreadStall" ? !$.model.bugMainThreadStall : $.model.bugMainThreadStall
      const bugIdleDomStorm = bug === "idleDomStorm" ? !$.model.bugIdleDomStorm : $.model.bugIdleDomStorm
      syncIdleStormLoop(false)
      const prices = computePrices($.model.billingCycle, $.model.appliedCoupon, bugSilentPayload)
      const next = $.evolve({
        bugSilentPayload,
        bugStaleRace,
        bugSwallowed500,
        bugDoubleSubmit,
        bugSerialWaterfall,
        bugMainThreadStall,
        bugIdleDomStorm,
        ...prices
      })
      syncLatestModel(next.model)
      return next
    },

    SetAllBugs: ($, { enabled }) => {
      syncIdleStormLoop(false)
      const prices = computePrices($.model.billingCycle, $.model.appliedCoupon, enabled)
      const next = $.evolve({
        bugSilentPayload: enabled,
        bugStaleRace: enabled,
        bugSwallowed500: enabled,
        bugDoubleSubmit: enabled,
        bugSerialWaterfall: enabled,
        bugMainThreadStall: enabled,
        bugIdleDomStorm: enabled,
        liveBanner: enabled ? "All 7 bugs planted" : "All 7 bugs fixed — hit ▶ Run Scout to verify PASS",
        ...prices
      })
      syncLatestModel(next.model)
      return next
    },

    ToggledSweepLayer: ($, { layerId }) => {
      const exists = $.model.sweepEnabledLayers.includes(layerId)
      const sweepEnabledLayers = exists
        ? $.model.sweepEnabledLayers.filter((id) => id !== layerId)
        : [...$.model.sweepEnabledLayers, layerId]
      const next = $.evolve({ sweepEnabledLayers })
      syncLatestModel(next.model)
      return next
    },

    ClickedRunSweep: ($) => {
      const next = $.evolve({ isRunningSweep: true })
      syncLatestModel(next.model)
      return next.run(RunSweepCmd.make({}))
    },

    ClickedFixSweepFinding: ($, { bug }) => {
      const bugSilentPayload = bug === "silentPayload" ? false : $.model.bugSilentPayload
      const bugStaleRace = bug === "staleRace" ? false : $.model.bugStaleRace
      const bugSwallowed500 = bug === "swallowed500" ? false : $.model.bugSwallowed500
      const bugDoubleSubmit = bug === "doubleSubmit" ? false : $.model.bugDoubleSubmit
      const bugSerialWaterfall = bug === "serialWaterfall" ? false : $.model.bugSerialWaterfall
      const bugMainThreadStall = bug === "mainThreadStall" ? false : $.model.bugMainThreadStall
      const bugIdleDomStorm = bug === "idleDomStorm" ? false : $.model.bugIdleDomStorm
      syncIdleStormLoop(false)
      const prices = computePrices($.model.billingCycle, $.model.appliedCoupon, bugSilentPayload)
      const next = $.evolve({
        bugSilentPayload,
        bugStaleRace,
        bugSwallowed500,
        bugDoubleSubmit,
        bugSerialWaterfall,
        bugMainThreadStall,
        bugIdleDomStorm,
        isRunningSweep: true,
        ...prices
      })
      syncLatestModel(next.model)
      return next.run(RunSweepCmd.make({}))
    },

    SweepFinished: ($, { durationMs, timings, findings, statesExplored, stepsExecuted, wasmStates }) => {
      const next = $.evolve({
        isRunningSweep: false,
        sweepDurationMs: durationMs,
        sweepTimings: timings,
        sweepFindings: findings,
        sweepStatesExplored: statesExplored,
        sweepStepsExecuted: stepsExecuted,
        sweepWasmStates: wasmStates
      })
      syncLatestModel(next.model)
      return next
    },

    LiveActivity: ($, { control, banner }) => {
      const next = $.evolve({ activeControl: control, liveBanner: banner })
      syncLatestModel(next.model)
      return next
    },

    LoggedWireCall: ($, entry) => {
      const next = $.evolve({
        wireCallCount: $.model.wireCallCount + 1,
        wireLogs: [entry, ...$.model.wireLogs].slice(0, 24)
      })
      syncLatestModel(next.model)
      return next
    },

    SelectedBilling: ($, { cycle }) => {
      const prices = computePrices(cycle, $.model.appliedCoupon, $.model.bugSilentPayload)
      const next = $.evolve({ billingCycle: cycle, ...prices })
      syncLatestModel(next.model)
      return next
    },

    AppliedCoupon: ($, { code }) => {
      const normalized = code.trim().toUpperCase() || null
      const prices = computePrices($.model.billingCycle, normalized, $.model.bugSilentPayload)
      const next = $.evolve({ appliedCoupon: normalized, ...prices })
      syncLatestModel(next.model)
      return next
    },

    CatalogPending: ($, { tag }) => {
      const items = tag === "all" ? [...INITIAL_ITEMS] : INITIAL_ITEMS.filter((i) => i.tag === tag)
      const next = $.evolve({
        selectedTag: tag,
        renderedTag: tag,
        catalogItems: items,
        catalogError: null
      })
      syncLatestModel(next.model)
      return next
    },

    CatalogLoaded: ($, { tag, items, error }) => {
      const next = $.evolve({ renderedTag: tag, catalogItems: [...items], catalogError: error })
      syncLatestModel(next.model)
      return next
    },

    OrderSubmitted: ($) => {
      const next = $.evolve({ submittedOrderCount: $.model.submittedOrderCount + 1 })
      syncLatestModel(next.model)
      return next
    },

    ResetCheckout: ($) => {
      const prices = computePrices("monthly", null, $.model.bugSilentPayload)
      const next = $.evolve({
        billingCycle: "monthly",
        appliedCoupon: null,
        selectedTag: "all",
        renderedTag: "all",
        catalogItems: [...INITIAL_ITEMS],
        catalogError: null,
        submittedOrderCount: 0,
        ...prices
      })
      syncLatestModel(next.model)
      return next
    },

    ToggledDisclosure: ($, { panel }) => {
      const next =
        panel === "wire"
          ? $.evolve({ showWireDrawer: !$.model.showWireDrawer })
          : panel === "bugs"
            ? $.evolve({ showBugDrawer: !$.model.showBugDrawer })
            : $.evolve({ showSdkDrawer: !$.model.showSdkDrawer })
      syncLatestModel(next.model)
      return next
    },

    SelectedConnectTab: ($, { tab }) => {
      const next = $.evolve({ connectTab: tab })
      syncLatestModel(next.model)
      return next
    },

    ClickedCopy: ($, { key, text }) => {
      const next = $.evolve({ copiedKey: key })
      syncLatestModel(next.model)
      return next.run(CopyTextCmd.make({ text }))
    },

    ClearedCopy: ($) => {
      const next = $.evolve({ copiedKey: null })
      syncLatestModel(next.model)
      return next
    }
  },

  view: (h, model) =>
    h.div.class("min-h-screen bg-[#faf7f2] text-[#1a1614]").children(
      h.div.class("mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-10").children(
        h.header.class("flex items-center justify-between gap-4").children(
          h.button
            .attr("type", "button")
            .on("click", ScoutMessage.SwitchedPageView({ view: "arena" }))
            .class("flex cursor-pointer items-center gap-2.5 text-left")
            .children(
              h.img
                .attr("src", "/brand/scout-mark-animated.svg")
                .attr("alt", "scout")
                .attr("width", "28")
                .attr("height", "28")
                .class("rounded-md"),
              h.h1.class("text-lg font-semibold tracking-[-0.03em] text-[#1a1614]").children("scout")
            ),
          h.nav.attr("aria-label", "Primary").class("flex flex-wrap items-center gap-2 font-mono text-xs").children(
            model.pageView === "docs"
              ? h.button
                  .attr("type", "button")
                  .attr("data-testid", "nav-arena")
                  .on("click", ScoutMessage.SwitchedPageView({ view: "arena" }))
                  .class("cursor-pointer px-2 py-1.5 text-[#575049] transition hover:text-[#1a1614]")
                  .children("Overview")
              : h.span.class("hidden").children(),
            h.button
              .attr("type", "button")
              .attr("data-testid", "nav-docs")
              .on("click", ScoutMessage.SwitchedPageView({ view: "docs" }))
              .class(
                `cursor-pointer px-2 py-1.5 transition ${
                  model.pageView === "docs"
                    ? "font-semibold text-[#1a1614]"
                    : "text-[#575049] hover:text-[#1a1614]"
                }`
              )
              .children("Docs"),
            h.a
              .attr("href", "/SKILL.md")
              .class("inline-flex items-center px-2 py-1.5 text-[#575049] transition hover:text-[#1a1614]")
              .children("SKILL.md"),
            h.a
              .attr("href", "/llms.txt")
              .class("inline-flex items-center px-2 py-1.5 text-[#575049] transition hover:text-[#1a1614]")
              .children("llms.txt"),
            h.a
              .attr("href", "https://github.com/acoyfellow/scout")
              .attr("target", "_blank")
              .attr("rel", "noreferrer")
              .class("inline-flex items-center px-2 py-1.5 text-[#575049] transition hover:text-[#1a1614]")
              .children("GitHub ↗")
          )
        ),
        model.pageView === "docs"
          ? h.main.class("pt-10").children(renderDocsPage(h, model))
          : h.main.class("space-y-8 pb-12").children(
              renderHero(h, model),
              renderUnifiedDemoWidget(h, model),
              renderConnectAgentCard(h, model),
              h.div.class("mx-auto max-w-3xl").children(
                renderWorkflow(h),
                renderFooterDrawer(h, model)
              )
            )
      )
    )
})

const CommandHandlers = Layer.mergeAll(
  InitScout.layer,
  LoadDocsCmd.layer,
  RunSweepCmd.layer,
  CopyTextCmd.layer,
  RunPublicScanCmd.layer
)

export const ScoutApp = ScoutAppBase.pipe(Component.provide(CommandHandlers))
