import { Component, Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Layer } from "effect"
import { tokenizeJson, tokenizeMarkdown, tokenizeTla, tokenizeTs, type CodeToken } from "./highlight"
import { DOCS_QUADRANTS, type DocsCodeBlock } from "./docs"
import { CHECKOUT_TLA_SOURCE } from "../../packages/scout/src/everystate"
import {
  FINDING_FIX_RECIPES,
  FixAndVerifyCmd,
  ReplayFindingCmd,
  RunBenchCmd
} from "./demoCommands"
import { RunSweepCmd, syncIdleStormLoop } from "./sweepDemo"
import {
  BridgeSubscription,
  CopyTextCmd,
  DEFAULT_SWEEP_LAYERS,
  FetchCatalogCmd,
  INITIAL_CATALOG,
  InitScout,
  RunDiffCmd,
  RunHunterCmd,
  RunSpecCmd,
  ScoutMessage,
  ScoutModel,
  getLatestCatalogReqId,
  initialModel,
  nextCatalogReqId,
  syncLatestModel,
  type BillingCycle,
  type ScoutModelType
} from "./runtime"

const ScoutDef = Html.component({
  name: "ScoutApp",
  model: ScoutModel,
  message: ScoutMessage
})

type H = Parameters<Parameters<typeof ScoutDef.fragment>[0]>[0]

const renderTokens = (h: H, tokens: readonly CodeToken[]) =>
  tokens.map((tok) => (tok.cls ? h.span.class(tok.cls).children(tok.text) : tok.text))

const renderMarkdown = (h: H, md: string) =>
  tokenizeMarkdown(md).map((line) => {
    if (line.kind === "h2") return h.div.class("font-semibold text-[#c2410c]").children(line.text)
    if (line.kind === "h3") return h.div.class("mt-2 font-semibold text-[#1a1614]").children(line.text)
    if (line.kind === "blank") return h.div.class("h-2").children()
    return h.div.class("text-[#2f2a26]").children(...renderTokens(h, line.parts))
  })

const formatDollars = (cents: number): string => `$${(cents / 100).toFixed(2)}`

const computePrices = (
  cycle: BillingCycle,
  coupon: string | null,
  bugSilentPayload: boolean
): { basePriceCents: number; uiTotalCents: number; payloadChargeCents: number } => {
  const basePriceCents = cycle === "annual" ? 49000 : 4900
  const discounted = coupon === "SAVE50" ? Math.round(basePriceCents / 2) : basePriceCents
  return {
    basePriceCents,
    uiTotalCents: discounted,
    payloadChargeCents: coupon === "SAVE50" && bugSilentPayload ? basePriceCents : discounted
  }
}

const CLI_SNIPPET = `npx @acoyfellow/scout sweep https://scout.customer0.dev/ --inject --agent
npx @acoyfellow/scout verify f_ea213231
npx @acoyfellow/scout sweep https://scout.customer0.dev/ --inject --pack deep --agent
npx @acoyfellow/scout sweep https://scout.customer0.dev/ --layers spec:spock --spock checkout.spock`

const MCP_SNIPPET = `{
  "mcpServers": {
    "scout": {
      "command": "npx",
      "args": ["-y", "@acoyfellow/scout", "mcp"]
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
  npx @acoyfellow/scout sweep https://pr-42.example.com --inject --agent

# Attach to an already-logged-in browser tab
npx @acoyfellow/scout sweep https://pr-42.example.com --cmux surface:1000080039 --inject
npx @acoyfellow/scout sweep https://pr-42.example.com --cdp http://127.0.0.1:9222 --inject`

const DROP_IN_SNIPPET = `import { mountScoutDiagnostics } from "@acoyfellow/scout"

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

const renderStateGraph = (h: H, model: ScoutModelType) => {
  const nodes = model.graphNodes
  if (nodes.length === 0) {
    return h.div
      .class(
        "flex h-[132px] items-center justify-center rounded-lg border border-dashed border-[#e5ddd0] bg-[#faf7f2]/70 px-6 text-center text-xs text-[#8a7f74]"
      )
      .children("Run the fuzzer to map reachable states, inject races and 500s, and shrink failures.")
  }

  const width = Math.max(480, nodes.length * 84 + 40)
  const height = 140
  const posByHash = new Map<string, { x: number; y: number }>()
  nodes.forEach((node, idx) => {
    const x = 44 + idx * 80
    const y = idx % 2 === 0 ? 48 : 92
    posByHash.set(node.hash, { x, y })
  })

  const edgeNodes = model.graphEdges.map((edge, idx) => {
    const p1 = posByHash.get(edge.from)
    const p2 = posByHash.get(edge.to)
    if (!p1 || !p2) return null
    const stroke = edge.triggeredFailure ? "#dc2626" : edge.isFault ? "#ea580c" : "#cfc7bc"
    const dash = edge.isFault ? "4 4" : ""
    if (p1.x === p2.x && p1.y === p2.y) {
      const d = `M ${p1.x - 9} ${p1.y - 14} C ${p1.x - 22} ${p1.y - 40}, ${p1.x + 22} ${p1.y - 40}, ${p1.x + 9} ${p1.y - 14}`
      return h.path
        .key(`e-${idx}`)
        .attr("d", d)
        .attr("fill", "none")
        .attr("stroke", stroke)
        .attr("stroke-width", edge.triggeredFailure ? "2" : "1.4")
        .attr("stroke-dasharray", dash)
        .children()
    }
    const midX = Math.round((p1.x + p2.x) / 2)
    const curveY = Math.min(p1.y, p2.y) - (idx % 2 === 0 ? 18 : -18)
    const d = `M ${p1.x} ${p1.y} Q ${midX} ${curveY} ${p2.x} ${p2.y}`
    return h.path
      .key(`e-${idx}`)
      .attr("d", d)
      .attr("fill", "none")
      .attr("stroke", stroke)
      .attr("stroke-width", edge.triggeredFailure ? "2" : "1.4")
      .attr("stroke-dasharray", dash)
      .children()
  })

  const nodeBadges = nodes.map((node) => {
    const p = posByHash.get(node.hash)!
    const hasFail = node.failingIds.length > 0
    return h.div
      .key(`n-${node.hash}`)
      .attr("style", `left:${p.x}px;top:${p.y}px;transform:translate(-50%,-50%)`)
      .class("absolute flex flex-col items-center")
      .children(
        h.div
          .class(
            `flex h-7 w-7 items-center justify-center rounded-full border-2 font-mono text-[10px] font-semibold ${
              hasFail
                ? "border-[#dc2626] bg-[#fee2e2] text-[#b91c1c]"
                : "border-[#1a1614] bg-white text-[#1a1614]"
            }`
          )
          .children(`s${node.index}`),
        h.span.class("mt-0.5 font-mono text-[9px] text-[#8a7f74]").children(node.hash.slice(0, 6))
      )
  })

  return h.div.class("overflow-x-auto rounded-lg border border-[#ebe3d7] bg-[#faf7f2]/70 p-2").children(
    h.div
      .attr("style", `width:${width}px;height:${height}px`)
      .class("relative")
      .children(
        h.svg
          .attr("viewBox", `0 0 ${width} ${height}`)
          .attr("width", String(width))
          .attr("height", String(height))
          .class("absolute inset-0 block")
          .children(...edgeNodes.filter((n): n is NonNullable<typeof n> => n !== null)),
        ...nodeBadges
      )
  )
}

const renderPreviewPane = (h: H, model: ScoutModelType) => {
  const payloadDrifted = model.uiTotalCents !== model.payloadChargeCents
  const filterDrifted = model.selectedTag !== model.renderedTag
  const activeBugs = [
    model.bugSilentPayload,
    model.bugStaleRace,
    model.bugSwallowed500,
    model.bugDoubleSubmit,
    model.bugSerialWaterfall,
    model.bugMainThreadStall,
    model.bugIdleDomStorm
  ].filter(Boolean).length
  const ringFor = (id: string) =>
    model.activeControl === id ? " ring-2 ring-[#ea580c] ring-offset-2 ring-offset-white" : ""

  return h.section.attr("id", "preview-pane").class("min-w-0 rounded-2xl border border-[#e5ddd0] bg-white").children(
    h.div.class("flex items-center justify-between gap-3 border-b border-[#efe8dc] px-5 py-3.5").children(
      h.div.class("flex min-w-0 items-center gap-2 font-mono text-xs text-[#1a1614]").children(
        h.span
          .attr("id", "preview-pulse")
          .class(
            `inline-block h-2 w-2 shrink-0 rounded-full ${
              activeBugs === 0 ? "bg-[#16a34a]" : model.activeControl ? "animate-pulse bg-[#ea580c]" : "bg-[#ea580c]"
            }`
          )
          .children(),
        h.span.class("truncate font-medium").children("pr-42.acme-checkout.pages.dev")
      ),
      h.div.class("flex shrink-0 items-center gap-3 font-mono text-[11px]").children(
        h.button
          .attr("type", "button")
          .attr("data-testid", "toggle-all-bugs")
          .on("click", ScoutMessage.SetAllBugs({ enabled: activeBugs === 0 }))
          .class("cursor-pointer text-[#575049] transition hover:text-[#1a1614]")
          .children(activeBugs === 0 ? "Plant all" : "Fix all"),
        h.button
          .attr("type", "button")
          .on("click", ScoutMessage.ResetPreview())
          .class("cursor-pointer text-[#8a7f74] transition hover:text-[#1a1614]")
          .children("Reset")
      )
    ),
    model.liveBanner
      ? h.div
          .attr("data-testid", "live-activity-banner")
          .class(
            `flex items-center gap-2 border-b px-5 py-2 font-mono text-[11px] ${
              model.activeControl === "fault"
                ? "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
                : model.liveBanner.startsWith("Verified fixed") || model.liveBanner.includes("0 invariant")
                  ? "border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]"
                  : "border-[#fed7aa] bg-[#fff7ed] text-[#9a3412]"
            }`
          )
          .children(
            h.span.class("inline-block h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-current").children(),
            h.span.class("truncate").children(model.liveBanner)
          )
      : h.span.class("hidden").children(),
    h.div.class("space-y-6 p-5").children(
      h.div.class("grid grid-cols-2 gap-1.5").children(
        (
          [
            ["silentPayload", "Silent payload", model.bugSilentPayload],
            ["staleRace", "Stale race", model.bugStaleRace],
            ["swallowed500", "Swallowed 500", model.bugSwallowed500],
            ["doubleSubmit", "Double submit", model.bugDoubleSubmit],
            ["serialWaterfall", "Serial waterfall", model.bugSerialWaterfall],
            ["mainThreadStall", "Main-thread stall", model.bugMainThreadStall],
            ["idleDomStorm", "Idle DOM storm", model.bugIdleDomStorm]
          ] as const
        ).map(([key, label, active]) =>
          h.button
            .key(key)
            .attr("type", "button")
            .on("click", ScoutMessage.ToggledBug({ bug: key }))
            .class(
              `cursor-pointer truncate rounded-lg border px-2.5 py-1.5 text-left font-mono text-[11px] transition ${
                active
                  ? "border-[#fecaca] bg-[#fef2f2] text-[#b91c1c]"
                  : "border-[#e5ddd0] bg-[#faf7f2] text-[#78716c] hover:text-[#1a1614]"
              }`
            )
            .children(`${active ? "●" : "○"} ${label}`)
        )
      ),
      h.div.class("space-y-4 border-t border-[#efe8dc] pt-5").children(
        h.div.class("flex items-start justify-between gap-4").children(
          h.div.class("space-y-2").children(
            h.div.class("text-base font-semibold tracking-tight text-[#1a1614]").children("Pro Workspace"),
            h.div
              .class(
                `inline-flex rounded-lg border border-[#e5ddd0] bg-[#faf7f2] p-0.5 font-mono text-[11px] transition${ringFor("billing")}`
              )
              .children(
                (["monthly", "annual"] as const).map((cycle) =>
                  h.button
                    .key(cycle)
                    .attr("type", "button")
                    .on("click", ScoutMessage.SetBilling({ cycle }))
                    .class(
                      `cursor-pointer rounded-md px-2.5 py-1 transition ${
                        model.billingCycle === cycle
                          ? "bg-[#1a1614] text-white"
                          : "text-[#78716c] hover:text-[#1a1614]"
                      }`
                    )
                    .children(cycle)
                )
              )
          ),
          h.div.class("text-right").children(
            h.div
              .attr("data-testid", "displayed-total")
              .class("font-mono text-2xl font-semibold tracking-tight text-[#1a1614]")
              .children(formatDollars(model.uiTotalCents)),
            h.div
              .class(`mt-0.5 font-mono text-[11px] ${payloadDrifted ? "font-semibold text-[#b91c1c]" : "text-[#8a7f74]"}`)
              .children(`payload ${formatDollars(model.payloadChargeCents)}`)
          )
        ),
        h.div.class("flex gap-2").children(
          h.input
            .attr("type", "text")
            .attr("value", model.promoInput)
            .attr("placeholder", "SAVE50")
            .on("input", ({ value }: { readonly value: string }) =>
              ScoutMessage.UpdatedPromoInput({ value })
            )
            .class(
              `min-w-0 flex-1 rounded-lg border border-[#e5ddd0] bg-[#faf7f2]/60 px-3 py-2 font-mono text-xs text-[#1a1614] outline-none focus:border-[#ea580c] focus:bg-white${ringFor("coupon")}`
            ),
          h.button
            .attr("type", "button")
            .on("click", ScoutMessage.AppliedCoupon({ code: model.promoInput }))
            .class(
              `cursor-pointer rounded-lg bg-[#1a1614] px-3.5 py-2 font-mono text-xs font-medium text-white transition hover:bg-[#332c28]${ringFor("coupon")}`
            )
            .children("Apply"),
          h.button
            .attr("type", "button")
            .on("click", ScoutMessage.SubmittedOrder())
            .class(
              `cursor-pointer rounded-lg border border-[#e5ddd0] bg-white px-3.5 py-2 font-mono text-xs font-medium text-[#1a1614] transition hover:border-[#ea580c]${ringFor("submit")}`
            )
            .children(
              model.submittedOrderCount > 0 ? `Order (${model.submittedOrderCount})` : "Place order"
            )
        )
      ),
      h.div.class("space-y-3 border-t border-[#efe8dc] pt-5").children(
        h.div.class("flex items-center justify-between gap-2").children(
          h.div.class("flex items-center gap-2 text-xs font-medium text-[#575049]").children(
            h.span.children("Add-ons"),
            filterDrifted
              ? h.span.class("rounded bg-[#fef2f2] px-1.5 py-0.5 font-mono text-[10px] text-[#b91c1c]").children(
                  `stale: ${model.renderedTag}`
                )
              : h.span.class("hidden").children()
          ),
          h.div.class("flex gap-1").children(
            (["all", "pro", "security"] as const).map((tag) =>
              h.button
                .key(tag)
                .attr("type", "button")
                .on("click", () => ScoutMessage.SelectedFilter({ tag, reqId: nextCatalogReqId() }))
                .class(
                  `cursor-pointer rounded-md px-2.5 py-1 font-mono text-[11px] transition ${
                    model.selectedTag === tag
                      ? "bg-[#1a1614] text-white"
                      : "text-[#78716c] hover:bg-[#faf7f2] hover:text-[#1a1614]"
                  }${ringFor(`filter:${tag}`)}`
                )
                .children(tag)
            )
          )
        ),
        model.catalogError
          ? h.div
              .class("rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 font-mono text-xs text-[#b91c1c]")
              .children(model.catalogError)
          : model.catalogItems.length === 0
            ? h.div
                .class("py-3 text-xs text-[#8a7f74]")
                .children("No add-ons.")
            : h.div.class("divide-y divide-[#f2ece2]").children(
                ...model.catalogItems.map((item) =>
                  h.div
                    .key(item.id)
                    .class("flex items-center justify-between py-2.5 text-xs")
                    .children(
                      h.div.class("flex items-center gap-2").children(
                        h.span.class("font-medium text-[#1a1614]").children(item.name),
                        h.span.class("font-mono text-[10px] text-[#8a7f74]").children(item.tag)
                      ),
                      h.span.class("font-mono text-[#575049]").children(`${formatDollars(item.priceCents)}/mo`)
                    )
                )
              )
      )
    )
  )
}

const renderSweepPane = (h: H, model: ScoutModelType) => {
  const timingById = new Map(model.sweepTimings.map((t) => [t.id, t]))
  const bugCount = model.sweepFindings.filter((f) => f.kind === "bug").length
  const perfCount = model.sweepFindings.filter((f) => f.kind === "perf").length

  return h.section.class("min-w-0 rounded-2xl border border-[#e5ddd0] bg-white").children(
    h.div.class("flex items-center justify-between gap-3 border-b border-[#efe8dc] px-5 py-3.5").children(
      h.div.class("min-w-0").children(
        h.div.class("text-sm font-semibold text-[#1a1614]").children("Layer Sweep"),
        h.div.class("mt-0.5 font-mono text-[11px] text-[#8a7f74]").children(
          model.sweepDurationMs !== null
            ? `${model.sweepTimings.length} layers · ${bugCount} bugs · ${perfCount} perf · ${model.sweepDurationMs}ms`
            : "Pluggable runtime, speed, leak & Spock layers -> ranked findings"
        )
      ),
      h.button
        .attr("type", "button")
        .attr("data-testid", "run-sweep")
        .on("click", ScoutMessage.ClickedRunSweep())
        .class(
          "shrink-0 cursor-pointer rounded-lg bg-[#c2410c] px-3.5 py-2 font-mono text-xs font-medium text-white transition hover:bg-[#9a3412]"
        )
        .children(model.isRunningSweep ? "Sweeping..." : "▶ Sweep Layers")
    ),
    h.div.class("space-y-4 p-5").children(
      h.div.class("flex flex-wrap gap-1.5").children(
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
      model.sweepDurationMs === null
        ? h.div
            .class("flex h-[156px] items-center justify-center rounded-lg border border-dashed border-[#e5ddd0] bg-[#faf7f2]/70 px-6 text-center text-xs leading-5 text-[#8a7f74]")
            .children(
              "Run all enabled layers in one pass: live MutationObserver idle culprit, Spock trace diff, concurrency invariants, serial waterfall, and click-to-paint INP."
            )
        : model.sweepFindings.length === 0
          ? h.div
              .attr("data-testid", "sweep-pass")
              .class("rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] px-4 py-3.5 font-mono text-xs text-[#166534]")
              .children(`PASS — 0 findings across ${model.sweepTimings.length} active layers (${model.sweepDurationMs}ms).`)
          : h.div.class("space-y-2.5").children(
              ...model.sweepFindings.map((f) => {
                const isCrit = f.severity === "critical"
                return h.div
                  .key(f.id)
                  .class(
                    `rounded-xl border p-3.5 font-mono text-[11px] ${
                      isCrit ? "border-[#fca5a5] bg-[#fef2f2]/70" : "border-[#efe8dc] bg-[#faf7f2]/60"
                    }`
                  )
                  .children(
                    h.div.class("flex items-start justify-between gap-2").children(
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
                        h.div.class("text-[10.5px] text-[#575049]").children(`where: ${f.attribution}`),
                        h.div.class("text-[10.5px] text-[#78716c]").children(`why: ${f.detail}`),
                        h.div.class("text-[10px] text-[#8a7f74]").children(`check: scout verify ${f.id}`)
                      ),
                      f.fixBug
                        ? h.button
                            .attr("type", "button")
                            .attr("data-testid", `fix-sweep-${f.fixBug}`)
                            .on("click", ScoutMessage.ClickedFixSweepFinding({ bug: f.fixBug }))
                            .class(
                              "shrink-0 cursor-pointer rounded-lg bg-[#1a1614] px-2.5 py-1.5 text-[10.5px] font-medium text-white transition hover:bg-[#332c28]"
                            )
                            .children("Fix & verify")
                        : h.span.class("hidden").children()
                    )
                  )
              })
            )
    )
  )
}

const renderHunterPane = (h: H, model: ScoutModelType) => {
  const selected =
    model.findings.find((f) => f.fingerprint === model.selectedFindingFp) ?? model.findings[0] ?? null
  const selectedRecipe = selected ? FINDING_FIX_RECIPES[selected.invariantId] ?? null : null
  const selectedFixed = selected ? model.fixedFingerprints.includes(selected.fingerprint) : false

  return h.section.class("min-w-0 rounded-2xl border border-[#e5ddd0] bg-white").children(
    h.div.class("flex items-center justify-between gap-3 border-b border-[#efe8dc] px-5 py-3.5").children(
      h.div.class("min-w-0").children(
        h.div.class("text-sm font-semibold text-[#1a1614]").children("State-Graph Fuzzer"),
        h.div.class("mt-0.5 font-mono text-[11px] text-[#8a7f74]").children(
          model.huntDurationMs !== null
            ? `${model.uniqueStates} states · ${model.stepsExecuted} steps · ${model.faultsInjected} faults · ${model.huntDurationMs}ms`
            : "Coverage · fetch chaos · delta-debug shrink"
        )
      ),
      h.button
        .attr("type", "button")
        .attr("data-testid", "run-hunt")
        .on("click", ScoutMessage.ClickedRunHunt())
        .class(
          "shrink-0 cursor-pointer rounded-lg bg-[#c2410c] px-3.5 py-2 font-mono text-xs font-medium text-white transition hover:bg-[#9a3412]"
        )
        .children(model.isRunningHunt ? "Hunting..." : "▶ Fuzz & Shrink")
    ),
    h.div.class("space-y-5 p-5").children(
      renderStateGraph(h, model),
      model.findings.length === 0
        ? model.huntDurationMs !== null
          ? h.div
              .class("rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] px-4 py-3 font-mono text-xs text-[#166534]")
              .children("PASS — 0 invariant failures across all explored states and faults.")
          : h.span.class("hidden").children()
        : h.div.class("space-y-2").children(
            ...model.findings.map((f) => {
              const isFixed = model.fixedFingerprints.includes(f.fingerprint)
              return h.button
                .key(f.fingerprint)
                .attr("type", "button")
                .on("click", ScoutMessage.SelectedFinding({ fingerprint: f.fingerprint }))
                .class(
                  `block w-full cursor-pointer rounded-xl border px-3.5 py-2.5 text-left transition ${
                    isFixed
                      ? "border-[#bbf7d0] bg-[#f0fdf4]/70"
                      : selected?.fingerprint === f.fingerprint
                        ? "border-[#ea580c] bg-[#fff7ed]"
                        : "border-[#efe8dc] bg-[#faf7f2]/50 hover:border-[#ded5c7]"
                  }`
                )
                .children(
                  h.div.class("flex items-center justify-between gap-2 font-mono text-xs").children(
                    h.span.class("min-w-0 truncate font-medium text-[#1a1614]").children(f.invariantId),
                    isFixed
                      ? h.span.class("shrink-0 whitespace-nowrap text-[11px] font-semibold text-[#166534]").children(
                          "✓ FIXED"
                        )
                      : h.span.class("shrink-0 whitespace-nowrap text-[11px] font-semibold text-[#c2410c]").children(
                          `${f.rawStepCount} → ${f.shrunkStepCount} step`
                        )
                  ),
                  h.div.class("mt-1 truncate font-mono text-[11px] text-[#78716c]").children(
                    f.minimalStepLabels.join(" -> ")
                  )
                )
            })
          ),
      selected
        ? h.div.class("space-y-3 border-t border-[#efe8dc] pt-4").children(
            h.div.class("flex flex-wrap items-center justify-between gap-2").children(
              h.div.class("flex items-center gap-2").children(
                h.button
                  .attr("type", "button")
                  .attr("data-testid", "replay-finding")
                  .on("click", ScoutMessage.ClickedReplayFinding({ fingerprint: selected.fingerprint }))
                  .class(
                    "cursor-pointer rounded-lg border border-[#e5ddd0] bg-[#faf7f2] px-2.5 py-1.5 font-mono text-[11px] font-medium text-[#1a1614] transition hover:border-[#ea580c]"
                  )
                  .children(model.isReplaying ? "Replaying..." : "▶ Replay repro"),
                selectedRecipe && !selectedFixed
                  ? h.button
                      .attr("type", "button")
                      .attr("data-testid", "fix-finding")
                      .on(
                        "click",
                        ScoutMessage.ClickedFixFinding({
                          bug: selectedRecipe.bugKey,
                          fingerprint: selected.fingerprint
                        })
                      )
                      .class(
                        "cursor-pointer rounded-lg bg-[#1a1614] px-2.5 py-1.5 font-mono text-[11px] font-medium text-white transition hover:bg-[#332c28]"
                      )
                      .children("Fix & re-verify")
                  : selectedFixed
                    ? h.span.class("rounded-lg bg-[#f0fdf4] px-2.5 py-1 font-mono text-[11px] font-semibold text-[#166534]").children(
                        "✓ Verified fixed"
                      )
                    : h.span.class("hidden").children()
              ),
              h.div.class("flex items-center gap-3").children(
                h.button
                  .attr("type", "button")
                  .on("click", ScoutMessage.ToggledDisclosure({ panel: "findingTicket" }))
                  .class("cursor-pointer font-mono text-[11px] text-[#575049] hover:text-[#1a1614]")
                  .children(model.showFindingTicket ? "Hide ticket ▴" : "Ticket ▾"),
                h.button
                  .attr("type", "button")
                  .on("click", ScoutMessage.ClickedCopy({ key: "finding", text: selected.markdown }))
                  .class("cursor-pointer font-mono text-[11px] text-[#8a7f74] hover:text-[#1a1614]")
                  .children(model.copiedKey === "finding" ? "Copied" : "Copy")
              )
            ),
            selectedRecipe
              ? h.div.class("overflow-hidden rounded-lg border border-[#efe8dc] bg-[#faf7f2] font-mono text-[11px]").children(
                  h.div.class("border-b border-[#efe8dc] px-3 py-1.5 text-[10px] text-[#78716c]").children(
                    `patch · ${selectedRecipe.file}`
                  ),
                  h.div.class("space-y-0.5 px-3 py-2 leading-5").children(
                    h.div.class("truncate text-[#b91c1c]").children(`- ${selectedRecipe.removed}`),
                    h.div.class("truncate text-[#166534]").children(`+ ${selectedRecipe.added}`)
                  )
                )
              : h.span.class("hidden").children(),
            model.showFindingTicket
              ? h.div
                  .class("max-h-[190px] overflow-auto rounded-lg border border-[#efe8dc] bg-[#faf7f2] p-3.5 font-mono text-[11px] leading-5")
                  .children(...renderMarkdown(h, selected.markdown))
              : h.span.class("hidden").children()
          )
        : h.span.class("hidden").children()
    )
  )
}

const renderBenchPane = (h: H, model: ScoutModelType) => {
  const maxMs = Math.max(
    1,
    ...model.benchBars.map((b) => b.startMs + b.durationMs),
    model.benchWaterfallMs
  )
  const wfDelta = model.benchWaterfallMs - model.benchBaseWaterfallMs
  const blkDelta = model.benchBlockingMs - model.benchBaseBlockingMs
  const actDelta = model.benchActionMs - model.benchBaseActionMs

  return h.section.class("min-w-0 rounded-2xl border border-[#e5ddd0] bg-white").children(
    h.div.class("flex items-center justify-between gap-3 border-b border-[#efe8dc] px-5 py-3.5").children(
      h.div.class("min-w-0").children(
        h.div.class("text-sm font-semibold text-[#1a1614]").children("Speed Bench"),
        h.div.class("mt-0.5 font-mono text-[11px] text-[#8a7f74]").children(
          model.benchDurationMs !== null
            ? `Live waterfall · LoAF · paint latency (${model.benchDurationMs}ms)`
            : "Measure waterfalls, LoAF blocking frames & main vs pr-42 delta"
        )
      ),
      h.button
        .attr("type", "button")
        .attr("data-testid", "run-bench")
        .on("click", ScoutMessage.ClickedRunBench())
        .class(
          "shrink-0 cursor-pointer rounded-lg bg-[#c2410c] px-3.5 py-2 font-mono text-xs font-medium text-white transition hover:bg-[#9a3412]"
        )
        .children(model.isRunningBench ? "Benching..." : "▶ Bench & Attribute")
    ),
    h.div.class("space-y-4 p-5").children(
      model.benchDurationMs === null
        ? h.div
            .class("flex h-[132px] items-center justify-center rounded-lg border border-dashed border-[#e5ddd0] bg-[#faf7f2]/70 px-6 text-center text-xs text-[#8a7f74]")
            .children("Measure live serial fetch waterfalls and real main-thread LoAF stalls, then fix and re-bench.")
        : h.div.class("space-y-4").children(
            h.div.class("grid grid-cols-3 gap-2 font-mono").children(
              (
                [
                  ["Boot waterfall", `${model.benchWaterfallMs}ms`, wfDelta, wfDelta > 40],
                  ["Blocking LoAF", `${model.benchBlockingMs}ms`, blkDelta, model.benchBlockingMs >= 50],
                  ["Filter paint", `${model.benchActionMs}ms`, actDelta, model.benchActionMs >= 80]
                ] as const
              ).map(([label, val, delta, bad]) =>
                h.div
                  .key(label)
                  .class(
                    `rounded-xl border px-3 py-2.5 ${
                      bad ? "border-[#fecaca] bg-[#fef2f2]/70" : "border-[#bbf7d0] bg-[#f0fdf4]/70"
                    }`
                  )
                  .children(
                    h.div.class("text-[10px] text-[#78716c]").children(label),
                    h.div.class("mt-0.5 text-base font-semibold text-[#1a1614]").children(val),
                    h.div
                      .class(`text-[10px] font-medium ${bad ? "text-[#b91c1c]" : "text-[#166534]"}`)
                      .children(delta >= 0 ? `+${delta}ms vs main` : `${delta}ms vs main`)
                  )
              )
            ),
            h.div.class("space-y-2 rounded-xl border border-[#efe8dc] bg-[#faf7f2]/60 p-3.5").children(
              h.div.class("flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-[#8a7f74]").children(
                h.span.children("Live timeline"),
                h.span.children(`${maxMs}ms span`)
              ),
              ...model.benchBars.map((bar, idx) => {
                const leftPct = Math.min(92, Math.round((bar.startMs / maxMs) * 100))
                const widthPct = Math.max(6, Math.min(100 - leftPct, Math.round((bar.durationMs / maxMs) * 100)))
                const barCls =
                  bar.kind === "blocking"
                    ? "bg-[#b91c1c]"
                    : bar.kind === "serial"
                      ? "bg-[#ea580c]"
                      : "bg-[#16a34a]"
                return h.div.key(`${idx}-${bar.label}`).class("space-y-1").children(
                  h.div.class("flex items-center justify-between font-mono text-[10.5px]").children(
                    h.span.class("truncate text-[#2f2a26]").children(bar.label),
                    h.span.class("shrink-0 text-[#78716c]").children(`${bar.durationMs}ms`)
                  ),
                  h.div.class("relative h-2 overflow-hidden rounded-full bg-[#efe8dc]").children(
                    h.div
                      .attr("style", `left:${leftPct}%;width:${widthPct}%`)
                      .class(`absolute top-0 bottom-0 rounded-full ${barCls}`)
                      .children()
                  )
                )
              })
            ),
            model.benchBottlenecks.length === 0
              ? h.div
                  .class("rounded-xl border border-[#bbf7d0] bg-[#f0fdf4] px-4 py-3 font-mono text-xs text-[#166534]")
                  .children("PASS — 0 speed regressions vs clean main baseline.")
              : h.div.class("space-y-2").children(
                  ...model.benchBottlenecks.map((b) =>
                    h.div
                      .key(b.id)
                      .class("rounded-xl border border-[#fecaca] bg-[#fef2f2]/50 p-3 font-mono text-[11px]")
                      .children(
                        h.div.class("flex items-start justify-between gap-2").children(
                          h.div.class("min-w-0").children(
                            h.div.class("font-semibold text-[#b91c1c]").children(b.title),
                            h.div.class("mt-0.5 text-[10.5px] text-[#575049]").children(b.attribution)
                          ),
                          h.button
                            .attr("type", "button")
                            .attr("data-testid", `fix-speed-${b.bugKey}`)
                            .on("click", ScoutMessage.ClickedFixSpeedBug({ bug: b.bugKey }))
                            .class(
                              "shrink-0 cursor-pointer rounded-lg bg-[#1a1614] px-2.5 py-1.5 text-[10.5px] font-medium text-white transition hover:bg-[#332c28]"
                            )
                            .children("Fix & re-bench")
                        )
                      )
                  )
                )
          )
    )
  )
}

const renderWireDrawer = (h: H, model: ScoutModelType) => {
  const redactedCount = model.wireLogs.filter((w) => w.redacted).length
  return h.section.class("rounded-2xl border border-[#e5ddd0] bg-white").children(
    h.button
      .attr("type", "button")
      .attr("data-testid", "toggle-wire")
      .on("click", ScoutMessage.ToggledDisclosure({ panel: "wire" }))
      .class("flex w-full cursor-pointer items-center justify-between gap-3 px-5 py-3 text-left font-mono text-xs")
      .children(
        h.div.class("flex flex-wrap items-center gap-2.5").children(
          h.span.class("font-semibold text-[#1a1614]").children("WebMCP wire"),
          h.span.class("rounded-md bg-[#faf7f2] px-2 py-0.5 text-[11px] text-[#575049]").children(
            `${model.wireCallCount} tool call${model.wireCallCount === 1 ? "" : "s"}`
          ),
          redactedCount > 0
            ? h.span.class("rounded-md bg-[#f0fdf4] px-2 py-0.5 text-[11px] text-[#166534]").children(
                `${redactedCount} redacted`
              )
            : h.span.class("hidden").children()
        ),
        h.span.class("text-[11px] text-[#8a7f74]").children(model.showWireDrawer ? "Hide ▴" : "Inspect calls ▾")
      ),
    model.showWireDrawer
      ? h.div.class("max-h-[210px] overflow-auto border-t border-[#efe8dc] px-5 py-3 font-mono text-[11px]").children(
          model.wireLogs.length === 0
            ? h.div.class("py-2 text-[#8a7f74]").children("Run Fuzzer, Diff, or TLA+ to watch live window.__SCOUT__.callTool() traffic.")
            : h.div.class("divide-y divide-[#f2ece2]").children(
                ...[...model.wireLogs].reverse().map((w) =>
                  h.div.key(String(w.id)).class("flex flex-wrap items-center justify-between gap-2 py-1.5").children(
                    h.div.class("flex min-w-0 items-center gap-2").children(
                      h.span.class("text-[#8a7f74]").children(`#${w.id}`),
                      h.span.class("font-semibold text-[#c2410c]").children(w.tool),
                      h.span.class("truncate text-[#575049]").children(w.inputSummary),
                      h.span.class("text-[#8a7f74]").children("→"),
                      h.span.class("truncate text-[#1a1614]").children(w.outputSummary)
                    ),
                    h.div.class("flex shrink-0 items-center gap-2").children(
                      w.redacted
                        ? h.span.class("rounded bg-[#f0fdf4] px-1.5 py-0.5 text-[10px] text-[#166534]").children(
                            "[REDACTED]"
                          )
                        : h.span.class("hidden").children(),
                      h.span.class("text-[#8a7f74]").children(`${w.durationMs}ms`)
                    )
                  )
                )
              )
        )
      : h.span.class("hidden").children()
  )
}

const renderDiffPane = (h: H, model: ScoutModelType) => {
  const divergedCount = model.diffRows.filter((r) => !r.matched).length
  const selectedRow =
    model.diffRows.find((r) => r.stepIndex === model.diffSelectedStep) ??
    model.diffRows.find((r) => !r.matched) ??
    null

  return h.section.class("min-w-0 rounded-2xl border border-[#e5ddd0] bg-white").children(
    h.div.class("flex items-center justify-between gap-3 border-b border-[#efe8dc] px-5 py-3.5").children(
      h.div.class("min-w-0").children(
        h.div.class("text-sm font-semibold text-[#1a1614]").children("Diff Oracle"),
        h.div.class("mt-0.5 font-mono text-[11px] text-[#8a7f74]").children(
          model.diffDurationMs !== null
            ? `${model.diffRows.length} actions · ${divergedCount} diverged · ${model.diffDurationMs}ms`
            : "main vs pr-42 in lockstep · 0 custom assertions"
        )
      ),
      h.button
        .attr("type", "button")
        .attr("data-testid", "run-diff")
        .on("click", ScoutMessage.ClickedRunDiff())
        .class(
          "shrink-0 cursor-pointer rounded-lg bg-[#c2410c] px-3.5 py-2 font-mono text-xs font-medium text-white transition hover:bg-[#9a3412]"
        )
        .children(model.isRunningDiff ? "Diffing..." : "▶ Diff Lockstep")
    ),
    h.div.class("space-y-4 p-5").children(
      model.diffRows.length === 0
        ? h.div
            .class("flex h-[132px] items-center justify-center rounded-lg border border-dashed border-[#e5ddd0] bg-[#faf7f2]/70 px-6 text-center text-xs text-[#8a7f74]")
            .children("Run the same action sequence against clean main and live pr-42 to catch silent regressions.")
        : h.div.class("space-y-1.5").children(
            ...model.diffRows.map((row) =>
              h.button
                .key(String(row.stepIndex))
                .attr("type", "button")
                .on("click", ScoutMessage.SelectedDiffRow({ stepIndex: row.stepIndex }))
                .class(
                  `flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left font-mono text-[11px] transition ${
                    selectedRow?.stepIndex === row.stepIndex
                      ? "border-[#ea580c] bg-[#fff7ed]"
                      : row.matched
                        ? "border-transparent bg-[#faf7f2]/70 hover:border-[#e5ddd0]"
                        : "border-[#fecaca] bg-[#fef2f2]/70"
                  }`
                )
                .children(
                  h.span.class("min-w-0 truncate text-[#1a1614]").children(
                    `${String(row.stepIndex).padStart(2, "0")}. ${row.label}`
                  ),
                  h.span
                    .class(
                      `shrink-0 whitespace-nowrap font-semibold ${
                        row.matched ? "text-[#15803d]" : "text-[#b91c1c]"
                      }`
                    )
                    .children(row.matched ? "MATCH" : "DIVERGED")
                )
            )
          ),
      model.diffShrunkLabels.length > 0
        ? h.div.class("rounded-lg border border-[#fed7aa] bg-[#fff7ed] px-3.5 py-2.5 font-mono text-[11px] text-[#9a3412]").children(
            `Shrunk ${model.diffRawSteps} → ${model.diffShrunkLabels.length} step: ${model.diffShrunkLabels.join(" -> ")}`
          )
        : h.span.class("hidden").children(),
      selectedRow && !selectedRow.matched
        ? h.pre
            .class("max-h-[180px] overflow-auto rounded-lg bg-[#141312] p-3.5 font-mono text-[11px] leading-5 text-[#faf7f2]")
            .children(...renderTokens(h, tokenizeJson(selectedRow.diffsJson)))
        : h.span.class("hidden").children()
    )
  )
}

const renderSpecPane = (h: H, model: ScoutModelType) => {
  const isConforming = model.specConformStatus === "conforms"
  const hasRun = model.specConformStatus !== null

  return h.section.class("min-w-0 rounded-2xl border border-[#e5ddd0] bg-white").children(
    h.div.class("flex items-center justify-between gap-3 border-b border-[#efe8dc] px-5 py-3.5").children(
      h.div.class("min-w-0").children(
        h.div.class("flex items-center gap-2").children(
          h.span.class("text-sm font-semibold text-[#1a1614]").children("TLA+ Conformance"),
          h.span.class("font-mono text-[10.5px] text-[#8a7f74]").children("everystate WASM")
        ),
        h.div.class("mt-0.5 font-mono text-[11px] text-[#8a7f74]").children(
          hasRun
            ? `${model.specDistinctStates} spec states (${model.specCheckMs}ms) · ${model.specMatched}/${model.specObservations} matched · ${model.specDurationMs ?? 0}ms`
            : "Model-check Checkout.tla + judge live fuzz traces"
        )
      ),
      h.button
        .attr("type", "button")
        .attr("data-testid", "run-spec-btn")
        .attr("disabled", model.isRunningSpec ? "true" : undefined)
        .on("click", ScoutMessage.ClickedRunSpec())
        .class(
          `shrink-0 cursor-pointer rounded-lg px-3.5 py-2 font-mono text-xs font-medium text-white transition ${
            model.isRunningSpec ? "bg-[#c2410c]/60" : "bg-[#c2410c] hover:bg-[#9a3412]"
          }`
        )
        .children(model.isRunningSpec ? "Checking..." : "▶ Check & Fuzz")
    ),
    h.div.class("space-y-5 p-5").children(
      model.specError
        ? h.div
            .class("rounded-xl border border-[#fecaca] bg-[#fef2f2] px-3.5 py-2.5 font-mono text-xs text-[#b91c1c]")
            .children(model.specError)
        : h.span.class("hidden").children(),
      !hasRun
        ? h.div
            .class("flex h-[132px] items-center justify-center rounded-lg border border-dashed border-[#e5ddd0] bg-[#faf7f2]/70 px-6 text-center text-xs leading-5 text-[#8a7f74]")
            .children(
              "Proves Checkout.tla in-browser, streams live scout transitions into everystate.conform(), and replays broken-model counterexamples."
            )
        : h.div.class("space-y-4").children(
            h.div
              .class(
                `rounded-xl border px-4 py-3.5 font-mono text-xs ${
                  isConforming
                    ? "border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]"
                    : "border-[#fecaca] bg-[#fef2f2] text-[#991b1b]"
                }`
              )
              .children(
                h.div.class("font-semibold").children(
                  isConforming
                    ? `CONFORMS — ${model.specMatched}/${model.specObservations} live transitions match Checkout.tla`
                    : `MISMATCH at line ${model.specFailingLine ?? "?"} (${model.specMatched}/${model.specObservations} matched)`
                ),
                ...model.specNearestSummary.map((line) =>
                  h.div.class("mt-2 text-[11px] font-medium text-[#9a3412]").children(line)
                ),
                model.specShrunkLabels.length > 0
                  ? h.div.class("mt-1.5 text-[11px] text-[#7c2d12]").children(
                      `Shrunk ${model.specRawSteps} → ${model.specShrunkLabels.length} step: ${model.specShrunkLabels.join(" -> ")}`
                    )
                  : h.span.class("hidden").children()
              ),
            model.specGuidedRows.length > 0
              ? h.div.class("space-y-2").children(
                  h.div.class("text-xs font-medium text-[#575049]").children("Spec-guided chaos replay"),
                  ...model.specGuidedRows.map((row) =>
                    h.div
                      .key(row.id)
                      .class("flex items-center justify-between gap-3 rounded-xl border border-[#efe8dc] bg-[#faf7f2]/60 px-3.5 py-2.5 font-mono text-[11px]")
                      .children(
                        h.div.class("min-w-0").children(
                          h.div.class("truncate font-medium text-[#1a1614]").children(row.label),
                          h.div.class("mt-0.5 truncate text-[10.5px] text-[#78716c]").children(row.nearestSummary)
                        ),
                        h.span
                          .class(
                            `shrink-0 whitespace-nowrap font-semibold ${
                              row.reproducedBug ? "text-[#c2410c]" : "text-[#15803d]"
                            }`
                          )
                          .children(row.reproducedBug ? "REPRODUCED LIVE" : "CONFORMS (SAFE)")
                      )
                  )
                )
              : h.span.class("hidden").children()
          ),
      h.div.class("flex flex-wrap items-center gap-4 border-t border-[#efe8dc] pt-4 font-mono text-[11px]").children(
        h.button
          .attr("type", "button")
          .on("click", ScoutMessage.ToggledDisclosure({ panel: "specSource" }))
          .class("cursor-pointer text-[#575049] transition hover:text-[#1a1614]")
          .children(model.showSpecSource ? "Checkout.tla ▴" : "Checkout.tla ▾"),
        model.specTraceRows.length > 0
          ? h.button
              .attr("type", "button")
              .on("click", ScoutMessage.ToggledDisclosure({ panel: "specTrace" }))
              .class("cursor-pointer text-[#575049] transition hover:text-[#1a1614]")
              .children(
                model.showSpecTrace
                  ? `JSONL trace (${model.specTraceRows.length}) ▴`
                  : `JSONL trace (${model.specTraceRows.length}) ▾`
              )
          : h.span.class("hidden").children()
      ),
      model.showSpecTrace && model.specTraceRows.length > 0
        ? h.div
            .class("max-h-[170px] space-y-1 overflow-auto rounded-lg bg-[#141312] p-3 font-mono text-[10.5px] leading-5")
            .children(
              ...model.specTraceRows.map((row) =>
                h.div
                  .key(String(row.index))
                  .class(
                    `flex items-start gap-2 rounded px-1.5 py-0.5 ${
                      row.isFailing ? "bg-[#dc2626]/25 ring-1 ring-[#f87171]/60" : ""
                    }`
                  )
                  .children(
                    h.span
                      .class(
                        `w-4 shrink-0 select-none text-right ${
                          row.isFailing ? "font-semibold text-[#fca5a5]" : "text-[#78716c]"
                        }`
                      )
                      .children(String(row.index)),
                    h.span.class("min-w-0 break-all text-[#faf7f2]").children(
                      ...renderTokens(h, tokenizeJson(row.jsonLine))
                    )
                  )
              )
            )
        : h.span.class("hidden").children(),
      model.showSpecSource
        ? h.div.class("space-y-2").children(
            h.div.class("flex justify-end").children(
              h.button
                .attr("type", "button")
                .on("click", ScoutMessage.ClickedCopy({ key: "tla", text: CHECKOUT_TLA_SOURCE }))
                .class("cursor-pointer font-mono text-[10.5px] text-[#8a7f74] hover:text-[#1a1614]")
                .children(model.copiedKey === "tla" ? "Copied" : "Copy .tla")
            ),
            h.pre
              .class("max-h-[220px] overflow-auto rounded-lg bg-[#141312] p-3.5 font-mono text-[11px] leading-5 text-[#faf7f2]")
              .children(...renderTokens(h, tokenizeTla(CHECKOUT_TLA_SOURCE)))
          )
        : h.span.class("hidden").children()
    )
  )
}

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
      .class("overflow-x-auto px-4 py-3.5 font-mono text-xs leading-6 text-[#faf7f2]")
      .children(
        ...(block.lang === "ts"
          ? renderTokens(h, tokenizeTs(block.code))
          : block.lang === "tla"
            ? renderTokens(h, tokenizeTla(block.code))
            : [h.span.class(block.lang === "bash" ? "text-[#86efac]" : "text-[#e7e5e4]").children(block.code)])
      )
  )

const renderDocsPage = (h: H, model: ScoutModelType) => {
  const active = DOCS_QUADRANTS.find((q) => q.id === model.docsQuadrant) ?? DOCS_QUADRANTS[0]!

  return h.div.class("grid gap-8 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start").children(
    h.nav.class("space-y-1.5 lg:sticky lg:top-8").children(
      h.div.class("px-3 pb-2 font-mono text-[10.5px] uppercase tracking-wider text-[#8a7f74]").children(
        "Documentation"
      ),
      ...DOCS_QUADRANTS.map((q) =>
        h.button
          .key(q.id)
          .attr("type", "button")
          .attr("data-testid", `docs-nav-${q.id}`)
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
          .children("← Open live arena")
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
                              .class(
                                `px-3.5 py-2.5 align-top ${cIdx === 0 ? "font-mono font-medium text-[#1a1614]" : ""}`
                              )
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

const renderFooterDrawer = (h: H, model: ScoutModelType) => {
  const isOpen = model.codeDrawer !== "none"
  const activeText = model.codeDrawer === "cli" ? CLI_SNIPPET : DROP_IN_SNIPPET

  return h.footer.class("border-t border-[#ebe3d7] pt-5").children(
    h.div.class("flex flex-wrap items-center justify-between gap-3").children(
      h.div.class("flex items-center gap-4 font-mono text-xs").children(
        h.button
          .attr("type", "button")
          .on("click", ScoutMessage.SelectedCodeDrawer({ drawer: model.codeDrawer === "cli" ? "none" : "cli" }))
          .class(
            `cursor-pointer transition ${
              model.codeDrawer === "cli" ? "font-semibold text-[#ea580c]" : "text-[#78716c] hover:text-[#1a1614]"
            }`
          )
          .children(model.codeDrawer === "cli" ? "CLI ▴" : "CLI ▾"),
        h.button
          .attr("type", "button")
          .on("click", ScoutMessage.SelectedCodeDrawer({ drawer: model.codeDrawer === "sdk" ? "none" : "sdk" }))
          .class(
            `cursor-pointer transition ${
              model.codeDrawer === "sdk" ? "font-semibold text-[#ea580c]" : "text-[#78716c] hover:text-[#1a1614]"
            }`
          )
          .children(model.codeDrawer === "sdk" ? "Drop-in SDK ▴" : "Drop-in SDK ▾")
      ),
      isOpen
        ? h.button
            .attr("type", "button")
            .on("click", ScoutMessage.ClickedCopy({ key: model.codeDrawer, text: activeText }))
            .class("cursor-pointer font-mono text-xs text-[#78716c] transition hover:text-[#1a1614]")
            .children(model.copiedKey === model.codeDrawer ? "Copied" : "Copy")
        : h.button
            .attr("type", "button")
            .on("click", ScoutMessage.SwitchedPageView({ view: "docs" }))
            .class("cursor-pointer font-mono text-xs text-[#c2410c] transition hover:underline")
            .children("Read the docs →")
    ),
    model.codeDrawer === "cli"
      ? h.pre
          .class("mt-3 overflow-x-auto rounded-xl bg-[#141312] px-4 py-3.5 font-mono text-xs leading-6 text-[#86efac]")
          .children(CLI_SNIPPET)
      : model.codeDrawer === "sdk"
        ? h.pre
            .class("mt-3 overflow-x-auto rounded-xl bg-[#141312] p-4 font-mono text-xs leading-6 text-[#faf7f2]")
            .children(...renderTokens(h, tokenizeTs(DROP_IN_SNIPPET)))
        : h.span.class("hidden").children()
  )
}

const renderHero = (h: H) =>
  h.section.class("mx-auto max-w-3xl pt-8 pb-6 text-center sm:pt-12 sm:pb-8").children(
    h.h2.class("text-3xl font-semibold leading-[1.08] tracking-[-0.035em] text-[#1a1614] sm:text-[44px]").children(
      "Catch UI bugs, leaks & slow paths in one sweep."
    ),
    h.p.class("mx-auto mt-3 max-w-xl text-sm leading-relaxed text-[#575049] sm:text-base").children(
      "Point Scout at any URL or PR preview. One run sweeps state invariants, WASM TLA+ / Spock traces, DOM leak attribution, boot waterfalls, and input latency."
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

  return h.section
    .attr("id", "demo")
    .class("mx-auto max-w-3xl overflow-hidden rounded-2xl border border-[#e5ddd0] bg-white shadow-[0_12px_40px_-24px_rgba(26,22,20,0.22)]")
    .children(
      h.div
        .attr("id", "preview-pane")
        .class("flex flex-wrap items-center justify-between gap-3 border-b border-[#efe8dc] bg-[#fcfaf7] px-5 py-4")
        .children(
          h.div.class("min-w-0 space-y-1").children(
            h.div.class("flex items-center gap-2 font-mono text-xs text-[#1a1614]").children(
              h.span
                .attr("id", "preview-pulse")
                .class(
                  `inline-block h-2.5 w-2.5 shrink-0 rounded-full ${
                    activeBugs === 0 ? "bg-[#16a34a]" : model.isRunningSweep ? "animate-pulse bg-[#ea580c]" : "bg-[#ea580c]"
                  }`
                )
                .children(),
              h.span.class("truncate font-semibold").children("pr-42.acme-checkout.pages.dev"),
              h.span
                .class(
                  `rounded-full px-2 py-0.5 text-[10px] font-medium ${
                    activeBugs === 0
                      ? "bg-[#f0fdf4] text-[#166534]"
                      : "bg-[#fff7ed] text-[#c2410c]"
                  }`
                )
                .children(activeBugs === 0 ? "clean" : `${activeBugs} bugs planted`)
            ),
            h.div.class("flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#78716c]").children(
              h.span.children(`UI ${formatDollars(model.uiTotalCents)}`),
              h.span.class("text-[#d6cdc0]").children("·"),
              h.span
                .class(model.uiTotalCents !== model.payloadChargeCents ? "font-semibold text-[#c2410c]" : "")
                .children(`payload ${formatDollars(model.payloadChargeCents)}`),
              h.span.class("text-[#d6cdc0]").children("·"),
              h.span.children(`orders ${model.submittedOrderCount}`),
              hasRun
                ? h.span.class("text-[#d6cdc0]").children("·")
                : h.span.class("hidden").children(),
              hasRun
                ? h.span.class("text-[#1a1614]").children(
                    `${model.sweepStatesExplored} states · ${model.sweepWasmStates} TLA+ · ${model.sweepDurationMs}ms`
                  )
                : h.span.class("hidden").children()
            )
          ),
          h.div.class("flex items-center gap-2").children(
            h.button
              .attr("type", "button")
              .attr("data-testid", "toggle-all-bugs")
              .on("click", ScoutMessage.SetAllBugs({ enabled: activeBugs === 0 }))
              .class(
                "cursor-pointer rounded-lg border border-[#e5ddd0] bg-white px-3 py-2 font-mono text-xs text-[#575049] transition hover:border-[#1a1614] hover:text-[#1a1614]"
              )
              .children(activeBugs === 0 ? "Plant bugs" : "Fix all"),
            h.button
              .attr("type", "button")
              .attr("data-testid", "run-sweep")
              .on("click", ScoutMessage.ClickedRunSweep())
              .class(
                "cursor-pointer rounded-lg bg-[#c2410c] px-4 py-2 font-mono text-xs font-semibold text-white shadow-sm transition hover:bg-[#9a3412]"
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
          ? h.div
              .class("rounded-xl border border-dashed border-[#e5ddd0] bg-[#faf7f2]/70 px-5 py-7 text-center")
              .children(
                h.div.class("text-sm font-medium text-[#1a1614]").children("Hit ▶ Run Scout to sweep the live checkout app."),
                h.div.class("mt-1.5 font-mono text-[11px] text-[#78716c]").children(
                  "Runs live in this tab: idle DOM MutationObserver · WASM Checkout.tla · state-machine fuzzer · boot waterfall · click-to-paint INP · viewport audit."
                )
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
          h.span.class("text-[10.5px] text-[#8a7f74]").children("CLI adds native Spock via --spock")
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
    { id: "cli" as const, label: "CLI", subtitle: "Zero-install via npx · --agent or --json", code: CLI_SNIPPET, lang: "bash" as const },
    { id: "mcp" as const, label: "MCP", subtitle: "Stdio JSON-RPC 2.0 · scout_sweep, scout_verify, scout_bench, scout_hunt", code: MCP_SNIPPET, lang: "json" as const },
    { id: "skill" as const, label: "Skill / llms.txt", subtitle: "Drop-in agent instructions at /SKILL.md and /llms.txt", code: SKILL_SNIPPET, lang: "bash" as const },
    { id: "auth" as const, label: "Auth & Browser", subtitle: "Env-var Access tokens, --storage-state, --cmux, or --cdp", code: AUTH_SNIPPET, lang: "bash" as const }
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
          h.span.class("text-[#8a7f74]").children(current.id === "mcp" ? "mcp.json" : current.id === "cli" ? "shell" : current.id === "skill" ? "agent skill" : "auth"),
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
          .children(
            ...(current.lang === "json" ? renderTokens(h, tokenizeJson(current.code)) : [current.code])
          )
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
          h.div.class("mt-0.5 text-[#1a1614]").children("9 built-in + custom")
        )
      )
    )
}

const renderWorkflow = (h: H) => {
  const steps = [
    {
      num: "01",
      title: "Wrap previews once",
      body: "Add maybeInjectScoutPreview to your Worker. Production stays untouched."
    },
    {
      num: "02",
      title: "Run on every PR",
      body: "Run hunt, diff, or conform in CI or from a coding agent loop."
    },
    {
      num: "03",
      title: "Fix from a short repro",
      body: "Failures exit 1 with a 1–2 step repro before a human opens the PR."
    }
  ]

  return h.section.class("grid gap-10 border-t border-[#e5ddd0] py-12 md:grid-cols-3").children(
    ...steps.map((s) =>
      h.div.key(s.num).class("space-y-2").children(
        h.div.class("font-mono text-xs text-[#c2410c]").children(s.num),
        h.h3.class("text-sm font-semibold text-[#1a1614]").children(s.title),
        h.p.class("text-sm leading-relaxed text-[#78716c]").children(s.body)
      )
    )
  )
}

const renderDemoBar = (h: H, model: ScoutModelType) =>
  h.div.attr("id", "demo").class("flex flex-wrap items-end justify-between gap-4 border-t border-[#e5ddd0] pt-12").children(
    h.div.class("space-y-1.5").children(
      h.h3.class("text-lg font-semibold tracking-[-0.02em] text-[#1a1614]").children(
        "Try it in the browser"
      ),
      h.p.class("text-sm text-[#78716c]").children(
        "The same pluggable layer engine you hand to an agent, pointed at a sample checkout with seven planted bugs."
      )
    ),
    h.div.class("inline-flex flex-wrap rounded-xl border border-[#e5ddd0] bg-white p-1 font-mono text-xs").children(
      h.button
        .attr("type", "button")
        .attr("data-testid", "tab-sweep")
        .on("click", ScoutMessage.SwitchedTab({ tab: "sweep" }))
        .class(
          `cursor-pointer rounded-lg px-3.5 py-1.5 transition ${
            model.activeTab === "sweep"
              ? "bg-[#1a1614] font-medium text-white"
              : "text-[#575049] hover:text-[#1a1614]"
          }`
        )
        .children("Sweep"),
      h.button
        .attr("type", "button")
        .attr("data-testid", "tab-hunter")
        .on("click", ScoutMessage.SwitchedTab({ tab: "hunter" }))
        .class(
          `cursor-pointer rounded-lg px-3.5 py-1.5 transition ${
            model.activeTab === "hunter"
              ? "bg-[#1a1614] font-medium text-white"
              : "text-[#575049] hover:text-[#1a1614]"
          }`
        )
        .children("Fuzzer"),
      h.button
        .attr("type", "button")
        .attr("data-testid", "tab-diff")
        .on("click", ScoutMessage.SwitchedTab({ tab: "diff" }))
        .class(
          `cursor-pointer rounded-lg px-3.5 py-1.5 transition ${
            model.activeTab === "diff"
              ? "bg-[#1a1614] font-medium text-white"
              : "text-[#575049] hover:text-[#1a1614]"
          }`
        )
        .children("Diff"),
      h.button
        .attr("type", "button")
        .attr("data-testid", "tab-spec")
        .on("click", ScoutMessage.SwitchedTab({ tab: "spec" }))
        .class(
          `cursor-pointer rounded-lg px-3.5 py-1.5 transition ${
            model.activeTab === "spec"
              ? "bg-[#1a1614] font-medium text-white"
              : "text-[#575049] hover:text-[#1a1614]"
          }`
        )
        .children("TLA+"),
      h.button
        .attr("type", "button")
        .attr("data-testid", "tab-bench")
        .on("click", ScoutMessage.SwitchedTab({ tab: "bench" }))
        .class(
          `cursor-pointer rounded-lg px-3.5 py-1.5 transition ${
            model.activeTab === "bench"
              ? "bg-[#1a1614] font-medium text-white"
              : "text-[#575049] hover:text-[#1a1614]"
          }`
        )
        .children("Speed")
    )
  )

const ScoutAppBase = ScoutDef.make({
  init: ($) => {
    const model = initialModel()
    syncLatestModel(model)
    syncIdleStormLoop(model.bugIdleDomStorm)
    return $.set(model).run(InitScout.make({}))
  },

  subscriptions: () => [BridgeSubscription],

  head: () => [Head.title("scout — Fuzz the state machine, not the pixels.")],

  update: {
    InitializedHosts: ($, { hosts }) => {
      const next = $.evolve({ mountedHosts: hosts })
      syncLatestModel(next.model)
      return next
    },

    SwitchedPageView: ($, { view }) => {
      if (typeof window !== "undefined") {
        const target = view === "docs" ? "/docs" : "/"
        if (window.location.pathname !== target) {
          window.history.pushState({}, "", target)
        }
      }
      const next = $.evolve({ pageView: view })
      syncLatestModel(next.model)
      return next
    },

    SelectedDocsQuadrant: ($, { quadrant }) => {
      const next = $.evolve({ pageView: "docs", docsQuadrant: quadrant })
      syncLatestModel(next.model)
      return next
    },

    SwitchedTab: ($, { tab }) => {
      const next = $.evolve({ activeTab: tab })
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
        fixedFingerprints: [],
        liveBanner: enabled ? "All 7 bugs planted" : "All 7 bugs fixed — re-run to verify PASS",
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
      const next = $.evolve({ activeTab: "sweep", isRunningSweep: true })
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
        activeTab: "sweep",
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

    WireLogAdded: ($, { entry }) => {
      const wireLogs = [...$.model.wireLogs, entry].slice(-30)
      const next = $.evolve({ wireLogs, wireCallCount: $.model.wireCallCount + 1 })
      syncLatestModel(next.model)
      return next
    },

    ClickedReplayFinding: ($, { fingerprint }) => {
      const next = $.evolve({ isReplaying: true, selectedFindingFp: fingerprint })
      syncLatestModel(next.model)
      return next.run(ReplayFindingCmd.make({ fingerprint }))
    },

    ReplayFinished: ($, { banner }) => {
      const next = $.evolve({ isReplaying: false, activeControl: null, liveBanner: banner })
      syncLatestModel(next.model)
      return next
    },

    ClickedFixFinding: ($, { bug, fingerprint }) => {
      const bugSilentPayload = bug === "silentPayload" ? false : $.model.bugSilentPayload
      const bugStaleRace = bug === "staleRace" ? false : $.model.bugStaleRace
      const bugSwallowed500 = bug === "swallowed500" ? false : $.model.bugSwallowed500
      const bugDoubleSubmit = bug === "doubleSubmit" ? false : $.model.bugDoubleSubmit
      const prices = computePrices($.model.billingCycle, $.model.appliedCoupon, bugSilentPayload)
      const target = $.model.findings.find((f) => f.fingerprint === fingerprint)
      const next = $.evolve({
        bugSilentPayload,
        bugStaleRace,
        bugSwallowed500,
        bugDoubleSubmit,
        isReplaying: true,
        ...prices
      })
      syncLatestModel(next.model)
      return next.run(
        FixAndVerifyCmd.make({
          fingerprint,
          invariantId: target?.invariantId ?? ""
        })
      )
    },

    FixVerified: ($, { fingerprint, passed, detail }) => {
      const fixedFingerprints = passed
        ? Array.from(new Set([...$.model.fixedFingerprints, fingerprint]))
        : $.model.fixedFingerprints
      const next = $.evolve({
        isReplaying: false,
        activeControl: null,
        fixedFingerprints,
        liveBanner: detail
      })
      syncLatestModel(next.model)
      return next
    },

    ClickedRunBench: ($) => {
      const next = $.evolve({ activeTab: "bench", isRunningBench: true })
      syncLatestModel(next.model)
      return next.run(RunBenchCmd.make({}))
    },

    ClickedFixSpeedBug: ($, { bug }) => {
      const bugSerialWaterfall = bug === "serialWaterfall" ? false : $.model.bugSerialWaterfall
      const bugMainThreadStall = bug === "mainThreadStall" ? false : $.model.bugMainThreadStall
      const next = $.evolve({
        bugSerialWaterfall,
        bugMainThreadStall,
        activeTab: "bench",
        isRunningBench: true
      })
      syncLatestModel(next.model)
      return next.run(RunBenchCmd.make({}))
    },

    BenchFinished: (
      $,
      {
        durationMs,
        waterfallMs,
        baseWaterfallMs,
        blockingMs,
        baseBlockingMs,
        actionMs,
        baseActionMs,
        bars,
        bottlenecks
      }
    ) => {
      const next = $.evolve({
        isRunningBench: false,
        benchDurationMs: durationMs,
        benchWaterfallMs: waterfallMs,
        benchBaseWaterfallMs: baseWaterfallMs,
        benchBlockingMs: blockingMs,
        benchBaseBlockingMs: baseBlockingMs,
        benchActionMs: actionMs,
        benchBaseActionMs: baseActionMs,
        benchBars: bars,
        benchBottlenecks: bottlenecks
      })
      syncLatestModel(next.model)
      return next
    },

    SetBilling: ($, { cycle }) => {
      const prices = computePrices(cycle, $.model.appliedCoupon, $.model.bugSilentPayload)
      const next = $.evolve({ billingCycle: cycle, ...prices })
      syncLatestModel(next.model)
      return next
    },

    UpdatedPromoInput: ($, { value }) => {
      const next = $.evolve({ promoInput: value })
      syncLatestModel(next.model)
      return next
    },

    AppliedCoupon: ($, { code }) => {
      const normalized = code.trim().toUpperCase()
      const appliedCoupon = normalized === "SAVE50" ? "SAVE50" : null
      const prices = computePrices($.model.billingCycle, appliedCoupon, $.model.bugSilentPayload)
      const next = $.evolve({ promoInput: normalized, appliedCoupon, ...prices })
      syncLatestModel(next.model)
      return next
    },

    SelectedFilter: ($, { tag, reqId }) => {
      const next = $.evolve({ selectedTag: tag, catalogLoading: true })
      syncLatestModel(next.model)
      return next.run(FetchCatalogCmd.make({ tag, reqId }))
    },

    CatalogPending: ($, { tag }) => {
      const next = $.evolve({ selectedTag: tag, catalogLoading: true })
      syncLatestModel(next.model)
      return next
    },

    CatalogLoaded: ($, { reqId, tag, items, error }) => {
      if (!$.model.bugStaleRace && reqId !== getLatestCatalogReqId()) {
        return $
      }
      const next = $.evolve({
        renderedTag: tag,
        catalogItems: items,
        catalogLoading: false,
        catalogError: error
      })
      syncLatestModel(next.model)
      return next
    },

    SubmittedOrder: ($) => {
      const nextCount = $.model.submittedOrderCount + 1
      const next = $.evolve({
        submittedOrderCount: $.model.bugDoubleSubmit ? nextCount : Math.min(1, nextCount)
      })
      syncLatestModel(next.model)
      return next
    },

    ResetPreview: ($) => {
      const prices = computePrices("monthly", null, $.model.bugSilentPayload)
      const next = $.evolve({
        billingCycle: "monthly",
        promoInput: "SAVE50",
        appliedCoupon: null,
        ...prices,
        selectedTag: "all",
        renderedTag: "all",
        catalogItems: [...INITIAL_CATALOG],
        catalogLoading: false,
        catalogError: null,
        submittedOrderCount: 0
      })
      syncLatestModel(next.model)
      return next
    },

    ClickedRunHunt: ($) => {
      const next = $.evolve({
        activeTab: "hunter",
        isRunningHunt: true,
        graphNodes: [],
        graphEdges: [],
        findings: [],
        fixedFingerprints: [],
        selectedFindingFp: null
      })
      syncLatestModel(next.model)
      return next.run(RunHunterCmd.make({}))
    },

    HuntProgress: ($, { nodes, edges, stepsExecuted, faultsInjected }) => {
      const next = $.evolve({
        graphNodes: nodes,
        graphEdges: edges,
        stepsExecuted,
        faultsInjected,
        uniqueStates: nodes.length
      })
      syncLatestModel(next.model)
      return next
    },

    HuntFinished: ($, { durationMs, stepsExecuted, faultsInjected, uniqueStates, nodes, edges, findings }) => {
      const next = $.evolve({
        isRunningHunt: false,
        huntDurationMs: durationMs,
        stepsExecuted,
        faultsInjected,
        uniqueStates,
        graphNodes: nodes,
        graphEdges: edges,
        findings,
        selectedFindingFp: findings[0]?.fingerprint ?? null
      })
      syncLatestModel(next.model)
      return next
    },

    SelectedFinding: ($, { fingerprint }) => {
      const next = $.evolve({ selectedFindingFp: fingerprint })
      syncLatestModel(next.model)
      return next
    },

    ClickedRunDiff: ($) => {
      const next = $.evolve({
        activeTab: "diff",
        isRunningDiff: true,
        diffRows: [],
        diffFirstStep: null,
        diffRawSteps: 0,
        diffShrunkLabels: [],
        diffSelectedStep: null
      })
      syncLatestModel(next.model)
      return next.run(RunDiffCmd.make({}))
    },

    DiffFinished: ($, { durationMs, rows, firstStep, rawSteps, shrunkLabels }) => {
      const next = $.evolve({
        isRunningDiff: false,
        diffDurationMs: durationMs,
        diffRows: rows,
        diffFirstStep: firstStep,
        diffRawSteps: rawSteps,
        diffShrunkLabels: shrunkLabels,
        diffSelectedStep: firstStep ?? rows[0]?.stepIndex ?? null
      })
      syncLatestModel(next.model)
      return next
    },

    SelectedDiffRow: ($, { stepIndex }) => {
      const next = $.evolve({ diffSelectedStep: stepIndex })
      syncLatestModel(next.model)
      return next
    },

    ClickedRunSpec: ($) => {
      const next = $.evolve({
        activeTab: "spec",
        isRunningSpec: true,
        specError: null
      })
      syncLatestModel(next.model)
      return next.run(RunSpecCmd.make({}))
    },

    SpecFinished: (
      $,
      {
        durationMs,
        checkStatus,
        distinctStates,
        checkMs,
        conformStatus,
        matched,
        observations,
        failingLine,
        message,
        nearestSummary,
        enabledSummary,
        rawSteps,
        shrunkLabels,
        shrinkAttempts,
        traceRows,
        guidedRows
      }
    ) => {
      const next = $.evolve({
        isRunningSpec: false,
        specError: null,
        specDurationMs: durationMs,
        specCheckStatus: checkStatus,
        specDistinctStates: distinctStates,
        specCheckMs: checkMs,
        specConformStatus: conformStatus,
        specMatched: matched,
        specObservations: observations,
        specFailingLine: failingLine,
        specMessage: message,
        specNearestSummary: nearestSummary,
        specEnabledSummary: enabledSummary,
        specRawSteps: rawSteps,
        specShrunkLabels: shrunkLabels,
        specShrinkAttempts: shrinkAttempts,
        specTraceRows: traceRows,
        specGuidedRows: guidedRows
      })
      syncLatestModel(next.model)
      return next
    },

    SpecFailed: ($, { error }) => {
      const next = $.evolve({
        isRunningSpec: false,
        specError: error
      })
      syncLatestModel(next.model)
      return next
    },

    ToggledDisclosure: ($, { panel }) => {
      const next =
        panel === "specSource"
          ? $.evolve({ showSpecSource: !$.model.showSpecSource })
          : panel === "specTrace"
            ? $.evolve({ showSpecTrace: !$.model.showSpecTrace })
            : panel === "wire"
              ? $.evolve({ showWireDrawer: !$.model.showWireDrawer })
              : panel === "bugs"
                ? $.evolve({ showBugDrawer: !$.model.showBugDrawer })
                : $.evolve({ showFindingTicket: !$.model.showFindingTicket })
      syncLatestModel(next.model)
      return next
    },

    SelectedCodeDrawer: ($, { drawer }) => {
      const next = $.evolve({ codeDrawer: drawer })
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
  FetchCatalogCmd.layer,
  RunSweepCmd.layer,
  RunHunterCmd.layer,
  RunDiffCmd.layer,
  RunSpecCmd.layer,
  ReplayFindingCmd.layer,
  FixAndVerifyCmd.layer,
  RunBenchCmd.layer,
  CopyTextCmd.layer
)

export const ScoutApp = ScoutAppBase.pipe(Component.provide(CommandHandlers))
