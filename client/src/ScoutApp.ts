import { Component, Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Layer } from "effect"
import type { DocsCodeBlock } from "./docs"
import { tokenizeJson, tokenizeTs, type CodeToken } from "./highlight"
import {
  BridgeSubscription,
  computePrices,
  CopyTextCmd,
  DEFAULT_SWEEP_LAYERS,
  getLoadedDocs,
  INITIAL_ITEMS,
  initialModel,
  InitScout,
  LoadDocsCmd,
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

const renderHero = (h: H) =>
  h.section.class("mx-auto max-w-3xl pt-8 pb-6 text-center sm:pt-12 sm:pb-8").children(
    h.h2.class("text-balance text-3xl font-semibold leading-[1.08] tracking-[-0.035em] text-[#1a1614] sm:text-[44px]").children(
      "Catch UI bugs, leaks & slow paths in one sweep."
    ),
    h.p.class("mx-auto mt-3 max-w-xl text-balance text-sm leading-relaxed text-[#575049] sm:text-base").children(
      "Point Scout at any URL or PR preview. One run sweeps state invariants, WASM TLA+ / Spock traces, Semguard static rules, DOM leak culprits, boot waterfalls, and input latency."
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
  const hasDrift = model.uiTotalCents !== model.payloadChargeCents
  const hasStaleRace = model.selectedTag !== model.renderedTag
  const hasDoubleOrder = model.submittedOrderCount > 1
  const ringFor = (ctrl: string) =>
    model.activeControl === ctrl ? " ring-2 ring-[#ea580c] ring-offset-2 ring-offset-[#faf7f2]" : ""

  return h.section
    .attr("id", "demo")
    .class("mx-auto max-w-3xl overflow-hidden rounded-2xl border border-[#e5ddd0] bg-white shadow-[0_12px_40px_-24px_rgba(26,22,20,0.22)]")
    .children(
      h.div
        .attr("id", "preview-pane")
        .class("flex flex-wrap items-center justify-between gap-3 border-b border-[#efe8dc] bg-[#fcfaf7] px-5 py-3.5")
        .children(
          h.div.class("flex min-w-0 items-center gap-2 font-mono text-xs text-[#1a1614]").children(
            h.span
              .attr("id", "preview-pulse")
              .class(
                `inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
                  activeBugs === 0 ? "bg-[#16a34a]" : model.isRunningSweep ? "animate-pulse bg-[#ea580c]" : "bg-[#ea580c]"
                }${ringFor("pulse")}`
              )
              .children(),
            h.span.class("truncate font-semibold").children("pr-42.acme-checkout.pages.dev"),
            h.span
              .class(
                `rounded-full px-2 py-0.5 text-[10px] font-medium ${
                  activeBugs === 0 ? "bg-[#f0fdf4] text-[#166534]" : "bg-[#fff7ed] text-[#c2410c]"
                }`
              )
              .children(activeBugs === 0 ? "clean" : `${activeBugs} bugs planted`)
          ),
          h.div.class("flex items-center gap-2").children(
            h.button
              .attr("type", "button")
              .attr("data-testid", "toggle-all-bugs")
              .on("click", ScoutMessage.SetAllBugs({ enabled: activeBugs === 0 }))
              .class(
                "cursor-pointer rounded-lg border border-[#e5ddd0] bg-white px-3 py-1.5 font-mono text-xs text-[#575049] transition hover:border-[#1a1614] hover:text-[#1a1614]"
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
      h.div.class("border-b border-[#efe8dc] bg-[#faf7f2]/70 px-5 py-4").children(
        h.div.class("flex flex-wrap items-center justify-between gap-3").children(
          h.div.class("flex flex-wrap items-center gap-2").children(
            h.div
              .class(`inline-flex rounded-lg border border-[#e5ddd0] bg-white p-0.5 font-mono text-[11px]${ringFor("billing")}`)
              .children(
                h.button
                  .attr("type", "button")
                  .on("click", ScoutMessage.SelectedBilling({ cycle: "monthly" }))
                  .class(
                    `cursor-pointer rounded-md px-2.5 py-1 transition ${
                      model.billingCycle === "monthly" ? "bg-[#1a1614] text-white" : "text-[#575049] hover:text-[#1a1614]"
                    }`
                  )
                  .children("Monthly"),
                h.button
                  .attr("type", "button")
                  .on("click", ScoutMessage.SelectedBilling({ cycle: "annual" }))
                  .class(
                    `cursor-pointer rounded-md px-2.5 py-1 transition ${
                      model.billingCycle === "annual" ? "bg-[#1a1614] text-white" : "text-[#575049] hover:text-[#1a1614]"
                    }`
                  )
                  .children("Annual")
              ),
            h.button
              .attr("type", "button")
              .on("click", ScoutMessage.AppliedCoupon({ code: model.appliedCoupon ? "" : "SAVE50" }))
              .class(
                `cursor-pointer rounded-lg border px-2.5 py-1.5 font-mono text-[11px] transition ${
                  model.appliedCoupon
                    ? "border-[#fed7aa] bg-[#fff7ed] font-medium text-[#c2410c]"
                    : "border-[#e5ddd0] bg-white text-[#575049] hover:border-[#1a1614]"
                }${ringFor("coupon")}`
              )
              .children(model.appliedCoupon ? `${model.appliedCoupon} ✓` : "Apply SAVE50")
          ),
          h.div.class("flex flex-wrap items-center gap-2.5 font-mono text-xs").children(
            h.div.class("text-right").children(
              h.span.class("text-base font-semibold text-[#1a1614]").children(formatDollars(model.uiTotalCents)),
              h.span
                .class(`ml-2 text-[11px] ${hasDrift ? "font-semibold text-[#b91c1c]" : "text-[#78716c]"}`)
                .children(
                  hasDrift
                    ? `payload ${formatDollars(model.payloadChargeCents)} · DRIFT`
                    : `payload ${formatDollars(model.payloadChargeCents)}`
                )
            ),
            h.button
              .attr("type", "button")
              .on("click", ScoutMessage.OrderSubmitted())
              .class(
                `cursor-pointer rounded-lg px-3 py-1.5 font-mono text-[11px] font-medium transition ${
                  hasDoubleOrder
                    ? "bg-[#b91c1c] text-white"
                    : "bg-[#1a1614] text-white hover:bg-[#332c28]"
                }${ringFor("submit")}`
              )
              .children(
                model.submittedOrderCount === 0
                  ? "Submit order"
                  : hasDoubleOrder
                    ? `${model.submittedOrderCount} orders!`
                    : "1 order ✓"
              )
          )
        ),
        h.div.class("mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#efe8dc] pt-3").children(
          h.div.class(`flex flex-wrap items-center gap-1.5${ringFor("filter")}`).children(
            ...(["all", "pro", "security"] as const).map((tag) =>
              h.button
                .key(tag)
                .attr("type", "button")
                .on("click", ScoutMessage.CatalogPending({ tag }))
                .class(
                  `cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[10.5px] transition ${
                    model.selectedTag === tag
                      ? "border-[#1a1614] bg-[#1a1614] text-white"
                      : "border-[#e5ddd0] bg-white text-[#575049] hover:text-[#1a1614]"
                  }`
                )
                .children(tag)
            ),
            hasStaleRace
              ? h.span
                  .class("rounded bg-[#fee2e2] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#b91c1c]")
                  .children(`STALE: showing ${model.renderedTag}`)
              : h.span.class("hidden").children(),
            model.catalogError
              ? h.span
                  .class("rounded bg-[#fff7ed] px-1.5 py-0.5 font-mono text-[10px] text-[#9a3412]")
                  .children(model.catalogError)
              : h.span.class("hidden").children()
          ),
          h.div.class("flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] text-[#575049]").children(
            ...(model.catalogItems.length === 0
              ? [h.span.class("text-[#8a7f74]").children("0 add-ons")]
              : model.catalogItems.map((item) =>
                  h.span
                    .key(item.id)
                    .class("rounded-md border border-[#e5ddd0] bg-white px-2 py-0.5")
                    .children(`${item.name} ${formatDollars(item.priceCents)}`)
                ))
          )
        )
      ),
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
                    ? "border-[#e5ddd0] bg-[#faf7f2] text-[#a8a29e]"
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
              "Click controls above or hit ▶ Run Scout to watch all 6 layers fuzz this checkout live."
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
              .class("cursor-pointer text-[#575049] transition hover:text-[#1a1614]")
              .children(model.showBugDrawer ? `Planted bugs (${activeBugs}/7) ▴` : `Planted bugs (${activeBugs}/7) ▾`),
            h.button
              .attr("type", "button")
              .attr("data-testid", "toggle-wire-drawer")
              .on("click", ScoutMessage.ToggledDisclosure({ panel: "wire" }))
              .class("cursor-pointer text-[#575049] transition hover:text-[#1a1614]")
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
              "cursor-pointer rounded-md border border-[#2a2623] bg-[#1f1c1a] px-2.5 py-0.5 text-[#d6d3d1] transition hover:border-[#57534e] hover:text-white"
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
          h.div.class("mt-0.5 text-[#1a1614]").children("10 built-in + custom")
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
        .class("cursor-pointer text-[#78716c] transition hover:text-[#1a1614]")
        .children(model.showSdkDrawer ? "Drop-in SDK ▴" : "Drop-in SDK ▾"),
      model.showSdkDrawer
        ? h.button
            .attr("type", "button")
            .on("click", ScoutMessage.ClickedCopy({ key: "sdk", text: DROP_IN_SNIPPET }))
            .class("cursor-pointer text-[#78716c] transition hover:text-[#1a1614]")
            .children(model.copiedKey === "sdk" ? "Copied" : "Copy")
        : h.button
            .attr("type", "button")
            .on("click", ScoutMessage.SwitchedPageView({ view: "docs" }))
            .class("cursor-pointer text-[#c2410c] transition hover:underline")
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

const renderDocsPage = (h: H, model: ScoutModelType) => {
  const docsMod = getLoadedDocs()
  if (!docsMod) {
    return h.div.class("py-12 text-center font-mono text-xs text-[#78716c]").children("Loading documentation...")
  }
  const active = docsMod.DOCS_QUADRANTS.find((q) => q.id === model.docsQuadrant) ?? docsMod.DOCS_QUADRANTS[0]!

  return h.div.class("grid gap-8 lg:grid-cols-[220px_minmax(0,1fr)]").children(
    h.aside.class("space-y-2").children(
      h.div.class("px-3 pb-1 font-mono text-[10.5px] uppercase tracking-wider text-[#8a7f74]").children("Documentation"),
      ...docsMod.DOCS_QUADRANTS.map((q) =>
        h.button
          .key(q.id)
          .attr("type", "button")
          .attr("data-testid", `docs-tab-${q.id}`)
          .on("click", ScoutMessage.SelectedDocsQuadrant({ quadrant: q.id }))
          .class(
            `block w-full cursor-pointer rounded-xl px-3 py-2.5 text-left transition ${
              model.docsQuadrant === q.id
                ? "bg-white font-medium text-[#1a1614] ring-1 ring-[#e5ddd0]"
                : "text-[#575049] hover:bg-white/60 hover:text-[#1a1614]"
            }`
          )
          .children(
            h.div.class("text-sm").children(q.label),
            h.div.class("mt-0.5 font-mono text-[10.5px] text-[#8a7f74]").children(q.subtitle)
          )
      ),
      h.div.class("pt-4").children(
        h.button
          .attr("type", "button")
          .on("click", ScoutMessage.SwitchedPageView({ view: "arena" }))
          .class("cursor-pointer px-3 font-mono text-xs text-[#ea580c] transition hover:text-[#c2410c]")
          .children("← Back to demo")
      )
    ),
    h.div.class("min-w-0 space-y-6").children(
      h.div.class("border-b border-[#ebe3d7] pb-5").children(
        h.div.class("font-mono text-[11px] uppercase tracking-wider text-[#ea580c]").children(
          `${active.label} · ${active.subtitle}`
        ),
        h.p.class("mt-2 max-w-2xl text-sm leading-6 text-[#575049]").children(active.summary)
      ),
      ...active.articles.map((article) =>
        h.article
          .key(article.id)
          .class("space-y-4 rounded-2xl border border-[#e5ddd0] bg-white p-6")
          .children(
            h.div.children(
              h.h2.class("text-lg font-semibold tracking-tight text-[#1a1614]").children(article.title),
              h.p.class("mt-1.5 text-sm leading-6 text-[#575049]").children(article.lead)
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
      )
    )
  )
}

const ScoutAppBase = ScoutDef.make({
  init: ($) => {
    const model = initialModel()
    syncLatestModel(model)
    syncIdleStormLoop(model.bugIdleDomStorm)
    return $.set(model).run(InitScout.make({}))
  },

  subscriptions: () => [BridgeSubscription],

  head: () => [Head.title("scout — Catch UI bugs, leaks & slow paths in one sweep.")],

  update: {
    ScoutReady: ($) => $,

    DocsReady: ($) => {
      const next = $.evolve({ docsLoaded: true })
      syncLatestModel(next.model)
      return next
    },

    SwitchedPageView: ($, { view }) => {
      if (typeof window !== "undefined") {
        const target = view === "docs" ? "/docs" : "/"
        if (window.location.pathname !== target) window.history.pushState({}, "", target)
      }
      const next = $.evolve({ pageView: view })
      syncLatestModel(next.model)
      return view === "docs" && !getLoadedDocs() ? next.run(LoadDocsCmd.make({})) : next
    },

    SelectedDocsQuadrant: ($, { quadrant }) => {
      const next = $.evolve({ docsQuadrant: quadrant })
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
      syncIdleStormLoop(bugIdleDomStorm)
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
      syncIdleStormLoop(enabled)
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
      syncIdleStormLoop(bugIdleDomStorm)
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
                .attr("src", "/brand/scout-mark.svg")
                .attr("alt", "scout")
                .attr("width", "24")
                .attr("height", "24")
                .class("rounded-md"),
              h.h1.class("text-lg font-semibold tracking-[-0.03em] text-[#1a1614]").children("scout")
            ),
          h.nav.attr("aria-label", "Primary").class("flex flex-wrap items-center gap-4 font-mono text-xs").children(
            model.pageView === "docs"
              ? h.button
                  .attr("type", "button")
                  .attr("data-testid", "nav-arena")
                  .on("click", ScoutMessage.SwitchedPageView({ view: "arena" }))
                  .class("cursor-pointer text-[#575049] transition hover:text-[#1a1614]")
                  .children("Overview")
              : h.span.class("hidden").children(),
            h.button
              .attr("type", "button")
              .attr("data-testid", "nav-docs")
              .on("click", ScoutMessage.SwitchedPageView({ view: "docs" }))
              .class(
                `cursor-pointer transition ${
                  model.pageView === "docs"
                    ? "font-semibold text-[#1a1614]"
                    : "text-[#575049] hover:text-[#1a1614]"
                }`
              )
              .children("Docs"),
            h.a
              .attr("href", "/SKILL.md")
              .class("text-[#575049] transition hover:text-[#1a1614]")
              .children("SKILL.md"),
            h.a
              .attr("href", "/llms.txt")
              .class("text-[#575049] transition hover:text-[#1a1614]")
              .children("llms.txt"),
            h.a
              .attr("href", "https://github.com/acoyfellow/scout")
              .attr("target", "_blank")
              .attr("rel", "noreferrer")
              .class("text-[#575049] transition hover:text-[#1a1614]")
              .children("GitHub ↗")
          )
        ),
        model.pageView === "docs"
          ? h.div.class("pt-10").children(renderDocsPage(h, model))
          : h.div.class("space-y-8 pb-12").children(
              renderHero(h),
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
  CopyTextCmd.layer
)

export const ScoutApp = ScoutAppBase.pipe(Component.provide(CommandHandlers))
