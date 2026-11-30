import { Component, Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Layer } from "effect"
import { tokenizeJson, tokenizeMarkdown, tokenizeTla, tokenizeTs, type CodeToken } from "./highlight"
import { CHECKOUT_TLA_SOURCE } from "../../packages/scout/src/everystate"
import {
  BridgeSubscription,
  CopyTextCmd,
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

const CLI_SNIPPET = `# Fuzz any preview deploy, inject races & 500s, shrink crashes to 1-2 step repros
npx @acoyfellow/scout hunt https://scout.customer0.dev/

# Diff main vs PR preview in lockstep with zero custom assertions
npx @acoyfellow/scout diff "https://scout.customer0.dev/?mode=clean" "https://scout.customer0.dev/"

# Model-check Checkout.tla + judge live preview traces via everystate conform (WASM, no Java)
npx @acoyfellow/scout conform "https://scout.customer0.dev/?mode=clean"
npx @acoyfellow/scout conform "https://scout.customer0.dev/"`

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
  ],
  invariants: [
    {
      id: "checkout_total_matches_payload",
      title: "Displayed total matches charge payload",
      severity: "critical",
      check: () => ({
        ok: store.uiTotalCents === store.payloadChargeCents,
        expected: "uiTotalCents === payloadChargeCents",
        actual: \`\${store.uiTotalCents} vs \${store.payloadChargeCents}\`,
        detail: "Verify discount reached payment payload"
      })
    }
  ]
})`

const renderStateGraph = (h: H, model: ScoutModelType) => {
  const nodes = model.graphNodes
  if (nodes.length === 0) {
    return h.div
      .class(
        "flex h-[156px] items-center justify-center rounded-lg border border-dashed border-[#ded5c7] bg-[#faf7f2] px-4 text-center font-mono text-xs text-[#8a7f74]"
      )
      .children("Run the autonomous hunter to map visited stateHash nodes, injected fault edges, and failing states.")
  }

  const width = Math.max(520, nodes.length * 88 + 44)
  const height = 160
  const posByHash = new Map<string, { x: number; y: number }>()
  nodes.forEach((node, idx) => {
    const x = 48 + idx * 84
    const y = idx % 2 === 0 ? 54 : 102
    posByHash.set(node.hash, { x, y })
  })

  const edgeNodes = model.graphEdges.map((edge, idx) => {
    const p1 = posByHash.get(edge.from)
    const p2 = posByHash.get(edge.to)
    if (!p1 || !p2) return null
    const stroke = edge.triggeredFailure ? "#dc2626" : edge.isFault ? "#ea580c" : "#c7bfb4"
    const dash = edge.isFault ? "5 4" : ""
    if (p1.x === p2.x && p1.y === p2.y) {
      const d = `M ${p1.x - 10} ${p1.y - 16} C ${p1.x - 24} ${p1.y - 44}, ${p1.x + 24} ${p1.y - 44}, ${p1.x + 10} ${p1.y - 16}`
      return h.path
        .key(`e-${idx}`)
        .attr("d", d)
        .attr("fill", "none")
        .attr("stroke", stroke)
        .attr("stroke-width", edge.triggeredFailure ? "2.2" : "1.5")
        .attr("stroke-dasharray", dash)
        .children()
    }
    const midX = Math.round((p1.x + p2.x) / 2)
    const curveY = Math.min(p1.y, p2.y) - (idx % 2 === 0 ? 20 : -20)
    const d = `M ${p1.x} ${p1.y} Q ${midX} ${curveY} ${p2.x} ${p2.y}`
    return h.path
      .key(`e-${idx}`)
      .attr("d", d)
      .attr("fill", "none")
      .attr("stroke", stroke)
      .attr("stroke-width", edge.triggeredFailure ? "2.2" : "1.5")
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
            `flex h-8 w-8 items-center justify-center rounded-full border-2 font-mono text-[10px] font-semibold shadow-xs ${
              hasFail
                ? "border-[#dc2626] bg-[#fee2e2] text-[#b91c1c]"
                : "border-[#1a1614] bg-white text-[#1a1614]"
            }`
          )
          .children(`s${node.index}`),
        h.span.class("mt-0.5 rounded bg-[#faf7f2]/90 px-1 font-mono text-[9px] text-[#8a7f74]").children(
          node.hash.slice(0, 6)
        )
      )
  })

  return h.div.class("overflow-x-auto rounded-lg border border-[#ded5c7] bg-[#faf7f2] p-2").children(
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

const renderPreviewPane = (h: H, model: ScoutModelType) =>
  h.section.class("min-w-0 rounded-xl border border-[#ded5c7] bg-white shadow-xs").children(
    h.div.class("flex flex-wrap items-center justify-between gap-2 border-b border-[#ded5c7] bg-[#f7f2ea] px-4 py-2.5").children(
      h.div.class("flex items-center gap-2 font-mono text-xs text-[#1a1614]").children(
        h.span.class("inline-block h-2 w-2 rounded-full bg-[#ea580c]").children(),
        h.span.class("font-medium").children("pr-42.acme-checkout.pages.dev")
      ),
      h.span.class("font-mono text-[11px] text-[#575049]").children("LIVE TARGET APP")
    ),
    h.div.class("border-b border-[#ece5d9] bg-[#fcfaf6] px-4 py-2.5").children(
      h.div.class("flex flex-wrap items-center gap-1.5").children(
        h.span.class("mr-1 font-mono text-[10.5px] uppercase tracking-wider text-[#8a7f74]").children(
          "Seed bugs:"
        ),
        (
          [
            ["silentPayload", "Silent payload", model.bugSilentPayload],
            ["staleRace", "Stale race", model.bugStaleRace],
            ["swallowed500", "Swallowed 500", model.bugSwallowed500],
            ["doubleSubmit", "Double submit", model.bugDoubleSubmit]
          ] as const
        ).map(([key, label, active]) =>
          h.button
            .key(key)
            .attr("type", "button")
            .on("click", ScoutMessage.ToggledBug({ bug: key }))
            .class(
              `cursor-pointer rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition ${
                active
                  ? "border-[#fca5a5] bg-[#fef2f2] text-[#b91c1c]"
                  : "border-[#ded5c7] bg-white text-[#575049]"
              }`
            )
            .children(`${active ? "●" : "○"} ${label}`)
        )
      )
    ),
    h.div.class("space-y-4 p-5").children(
      h.div.class("rounded-lg border border-[#e7dfd3] bg-[#faf7f2] p-4").children(
        h.div.class("flex flex-wrap items-start justify-between gap-3").children(
          h.div.children(
            h.div.class("text-sm font-semibold text-[#1a1614]").children("Pro Workspace"),
            h.div.class("mt-1 inline-flex rounded-md border border-[#ded5c7] bg-white p-0.5 font-mono text-[11px]").children(
              (["monthly", "annual"] as const).map((cycle) =>
                h.button
                  .key(cycle)
                  .attr("type", "button")
                  .on("click", ScoutMessage.SetBilling({ cycle }))
                  .class(
                    `cursor-pointer rounded px-2 py-0.5 transition ${
                      model.billingCycle === cycle
                        ? "bg-[#1a1614] text-white"
                        : "text-[#575049]"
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
            h.div.class("font-mono text-[10.5px] text-[#8a7f74]").children(
              `payload: ${formatDollars(model.payloadChargeCents)}`
            )
          )
        ),
        h.div.class("mt-3 flex gap-2").children(
          h.input
            .attr("type", "text")
            .attr("value", model.promoInput)
            .attr("placeholder", "Promo code (SAVE50)")
            .on("input", ({ value }: { readonly value: string }) =>
              ScoutMessage.UpdatedPromoInput({ value })
            )
            .class(
              "min-w-0 flex-1 rounded-md border border-[#ded5c7] bg-white px-3 py-1.5 font-mono text-xs text-[#1a1614] outline-none focus:border-[#ea580c]"
            ),
          h.button
            .attr("type", "button")
            .on("click", ScoutMessage.AppliedCoupon({ code: model.promoInput }))
            .class(
              "cursor-pointer rounded-md bg-[#1a1614] px-3.5 py-1.5 font-mono text-xs font-medium text-white hover:bg-[#332c28]"
            )
            .children("Apply")
        ),
        h.div.class("mt-3 flex items-center justify-between gap-2 border-t border-[#e7dfd3] pt-3").children(
          h.div.class("font-mono text-[11px] text-[#575049]").children(
            model.appliedCoupon ? `Coupon ${model.appliedCoupon} active` : "No coupon applied"
          ),
          h.div.class("flex items-center gap-2").children(
            model.submittedOrderCount > 0
              ? h.span
                  .class(
                    `rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold ${
                      model.submittedOrderCount > 1
                        ? "bg-[#fef2f2] text-[#b91c1c]"
                        : "bg-[#f0fdf4] text-[#15803d]"
                    }`
                  )
                  .children(`orders: ${model.submittedOrderCount}`)
              : h.span.class("hidden").children(),
            h.button
              .attr("type", "button")
              .on("click", ScoutMessage.SubmittedOrder())
              .class(
                "cursor-pointer rounded-md border border-[#ded5c7] bg-white px-3 py-1 font-mono text-[11px] font-medium text-[#1a1614] hover:border-[#ea580c]"
              )
              .children("Place order")
          )
        )
      ),
      h.div.children(
        h.div.class("mb-2 flex flex-wrap items-center justify-between gap-2").children(
          h.span.class("font-mono text-[11px] font-medium uppercase tracking-wider text-[#575049]").children(
            `Add-ons (active: ${model.selectedTag} · rendered: ${model.renderedTag})`
          ),
          h.div.class("flex gap-1").children(
            (["all", "pro", "security"] as const).map((tag) =>
              h.button
                .key(tag)
                .attr("type", "button")
                .on("click", () => ScoutMessage.SelectedFilter({ tag, reqId: nextCatalogReqId() }))
                .class(
                  `cursor-pointer rounded-md border px-2.5 py-1 font-mono text-[11px] transition ${
                    model.selectedTag === tag
                      ? "border-[#ea580c] bg-[#ea580c] text-white"
                      : "border-[#ded5c7] bg-white text-[#575049] hover:border-[#b5aa9d]"
                  }`
                )
                .children(tag)
            )
          )
        ),
        model.catalogError
          ? h.div
              .class("rounded-lg border border-[#fca5a5] bg-[#fef2f2] px-3 py-2.5 font-mono text-xs text-[#b91c1c]")
              .children(model.catalogError)
          : model.catalogItems.length === 0
            ? h.div
                .class("rounded-lg border border-[#e7dfd3] bg-[#faf7f2] px-3.5 py-4 text-xs text-[#575049]")
                .children("No add-ons match this filter.")
            : h.div.class("space-y-1.5").children(
                ...model.catalogItems.map((item) =>
                  h.div
                    .key(item.id)
                    .class(
                      "flex items-center justify-between rounded-lg border border-[#e7dfd3] bg-white px-3 py-2 text-xs"
                    )
                    .children(
                      h.div.class("flex items-center gap-2").children(
                        h.span.class("font-medium text-[#1a1614]").children(item.name),
                        h.span.class("rounded bg-[#f3ede3] px-1.5 py-0.5 font-mono text-[10px] text-[#575049]").children(
                          item.tag
                        )
                      ),
                      h.span.class("font-mono text-[#575049]").children(`${formatDollars(item.priceCents)}/mo`)
                    )
                )
              )
      )
    )
  )

const renderHunterPane = (h: H, model: ScoutModelType) => {
  const selected =
    model.findings.find((f) => f.fingerprint === model.selectedFindingFp) ?? model.findings[0] ?? null

  return h.section.class("min-w-0 rounded-xl border border-[#ded5c7] bg-white shadow-xs").children(
    h.div.class("flex flex-wrap items-center justify-between gap-2 border-b border-[#ded5c7] bg-[#f7f2ea] px-4 py-2.5").children(
      h.div.class("flex items-center gap-2 font-mono text-xs").children(
        h.span.class("font-semibold text-[#ea580c]").children("AUTONOMOUS STATE-GRAPH HUNTER"),
        h.span.class("text-[#8a7f74]").children(
          model.huntDurationMs !== null ? `· ${model.huntDurationMs}ms` : "· zero scripted tests"
        )
      ),
      h.div.class("flex items-center gap-2").children(
        h.button
          .attr("type", "button")
          .attr("data-testid", "run-hunt")
          .on("click", ScoutMessage.ClickedRunHunt())
          .class(
            "cursor-pointer rounded-md bg-[#ea580c] px-3 py-1 font-mono text-xs font-medium text-white shadow-xs transition hover:bg-[#c2410c]"
          )
          .children(model.isRunningHunt ? "Hunting..." : "▶ Fuzz & Shrink"),
        h.button
          .attr("type", "button")
          .on("click", ScoutMessage.ResetPreview())
          .class(
            "cursor-pointer rounded-md border border-[#ded5c7] bg-white px-2.5 py-1 font-mono text-xs text-[#575049] hover:border-[#b5aa9d]"
          )
          .children("↺")
      )
    ),
    h.div.class("grid grid-cols-4 divide-x divide-[#ece5d9] border-b border-[#ece5d9] bg-[#fcfaf6] font-mono").children(
      (
        [
          ["STATES", String(model.uniqueStates)],
          ["STEPS", String(model.stepsExecuted)],
          ["FAULTS", String(model.faultsInjected)],
          ["BUGS SHRUNK", String(model.findings.length)]
        ] as const
      ).map(([label, val]) =>
        h.div.key(label).class("px-3 py-2").children(
          h.div.class("text-[10px] tracking-wider text-[#8a7f74]").children(label),
          h.div
            .class(
              `mt-0.5 text-sm font-semibold ${
                label === "BUGS SHRUNK" && model.findings.length > 0 ? "text-[#b91c1c]" : "text-[#1a1614]"
              }`
            )
            .children(val)
        )
      )
    ),
    h.div.class("space-y-4 p-4").children(
      h.div.children(
        h.div.class("mb-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] text-[#575049]").children(
          h.span.class("uppercase tracking-wider").children("Discovered State Graph (FNV-1a stateHash)"),
          h.span.class("text-[#8a7f74]").children("dashed = chaos/race · red = invariant failed")
        ),
        renderStateGraph(h, model)
      ),
      model.findings.length === 0
        ? h.div
            .class("rounded-lg border border-dashed border-[#ded5c7] bg-[#faf7f2] px-4 py-4 font-mono text-xs text-[#575049]")
            .children(
              model.huntDurationMs !== null
                ? "All invariants held across every explored state, injected 500, stale race, and double-submit."
                : "Click ▶ Fuzz & Shrink to explore the preview state graph, inject faults & races, and delta-debug shrink every failure."
            )
        : h.div.class("space-y-2").children(
            h.div.class("flex items-center justify-between font-mono text-[10.5px] uppercase tracking-wider text-[#575049]").children(
              h.span.children("Shrunk Counterexamples (Deduplicated)"),
              h.span.class("text-[#b91c1c]").children(`${model.findings.length} unique`)
            ),
            ...model.findings.map((f) =>
              h.button
                .key(f.fingerprint)
                .attr("type", "button")
                .on("click", ScoutMessage.SelectedFinding({ fingerprint: f.fingerprint }))
                .class(
                  `block w-full cursor-pointer rounded-lg border px-3 py-2.5 text-left transition ${
                    selected?.fingerprint === f.fingerprint
                      ? "border-[#ea580c] bg-[#fff4eb]"
                      : "border-[#fecaca] bg-[#fef2f2]/65 hover:border-[#ea580c]"
                  }`
                )
                .children(
                  h.div.class("flex items-center justify-between gap-2 font-mono text-[11px]").children(
                    h.span.class("min-w-0 truncate font-semibold text-[#1a1614]").children(f.invariantId),
                    h.span.class("shrink-0 whitespace-nowrap rounded bg-[#141312] px-1.5 py-0.5 text-[10px] text-[#fb923c]").children(
                      `${f.rawStepCount} -> ${f.shrunkStepCount} step${f.shrunkStepCount === 1 ? "" : "s"}`
                    )
                  ),
                  h.div.class("mt-1 text-xs text-[#575049]").children(f.detail),
                  h.div.class("mt-1.5 font-mono text-[10.5px] text-[#9a3412]").children(
                    `repro: ${f.minimalStepLabels.join(" -> ")}`
                  )
                )
            )
          ),
      selected
        ? h.div.children(
            h.div.class("mb-1.5 flex items-center justify-between").children(
              h.span.class("font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#ea580c]").children(
                `Verified Minimal Repro (${selected.shrinkAttempts} shrink replays)`
              ),
              h.button
                .attr("type", "button")
                .on("click", ScoutMessage.ClickedCopy({ key: "finding", text: selected.markdown }))
                .class(
                  "cursor-pointer rounded border border-[#ded5c7] bg-white px-2.5 py-0.5 font-mono text-[10.5px] text-[#575049] hover:border-[#ea580c]"
                )
                .children(model.copiedKey === "finding" ? "Copied" : "Copy markdown")
            ),
            h.div
              .class("max-h-[180px] overflow-auto rounded-lg border border-[#fed7aa] bg-[#fff4eb]/55 p-3 font-mono text-[11px] leading-5")
              .children(...renderMarkdown(h, selected.markdown))
          )
        : h.span.class("hidden").children()
    )
  )
}

const renderDiffPane = (h: H, model: ScoutModelType) => {
  const divergedCount = model.diffRows.filter((r) => !r.matched).length
  const selectedRow =
    model.diffRows.find((r) => r.stepIndex === model.diffSelectedStep) ??
    model.diffRows.find((r) => !r.matched) ??
    model.diffRows[0] ??
    null

  return h.section.class("min-w-0 rounded-xl border border-[#ded5c7] bg-white shadow-xs").children(
    h.div.class("flex flex-wrap items-center justify-between gap-2 border-b border-[#ded5c7] bg-[#f7f2ea] px-4 py-2.5").children(
      h.div.class("flex items-center gap-2 font-mono text-xs").children(
        h.span.class("font-semibold text-[#ea580c]").children("DIFFERENTIAL ORACLE · main vs pr-42"),
        h.span.class("text-[#8a7f74]").children(
          model.diffDurationMs !== null ? `· ${model.diffDurationMs}ms` : "· 0 custom assertions"
        )
      ),
      h.button
        .attr("type", "button")
        .attr("data-testid", "run-diff")
        .on("click", ScoutMessage.ClickedRunDiff())
        .class(
          "cursor-pointer rounded-md bg-[#ea580c] px-3 py-1 font-mono text-xs font-medium text-white shadow-xs transition hover:bg-[#c2410c]"
        )
        .children(model.isRunningDiff ? "Diffing..." : "▶ Diff Lockstep")
    ),
    h.div.class("grid grid-cols-3 divide-x divide-[#ece5d9] border-b border-[#ece5d9] bg-[#fcfaf6] font-mono").children(
      h.div.class("px-3 py-2").children(
        h.div.class("text-[10px] tracking-wider text-[#8a7f74]").children("LOCKSTEP ACTIONS"),
        h.div.class("mt-0.5 text-sm font-semibold text-[#1a1614]").children(String(model.diffRows.length))
      ),
      h.div.class("px-3 py-2").children(
        h.div.class("text-[10px] tracking-wider text-[#8a7f74]").children("DIVERGED STEPS"),
        h.div
          .class(`mt-0.5 text-sm font-semibold ${divergedCount > 0 ? "text-[#b91c1c]" : "text-[#15803d]"}`)
          .children(String(divergedCount))
      ),
      h.div.class("px-3 py-2").children(
        h.div.class("text-[10px] tracking-wider text-[#8a7f74]").children("SHRUNK REPRO"),
        h.div.class("mt-0.5 text-sm font-semibold text-[#c2410c]").children(
          model.diffShrunkLabels.length > 0
            ? `${model.diffRawSteps} -> ${model.diffShrunkLabels.length} step`
            : "—"
        )
      )
    ),
    h.div.class("space-y-4 p-4").children(
      model.diffRows.length === 0
        ? h.div
            .class("rounded-lg border border-dashed border-[#ded5c7] bg-[#faf7f2] px-4 py-6 text-center font-mono text-xs text-[#575049]")
            .children(
              "Click ▶ Diff Lockstep to drive the exact same actions into clean main and live pr-42 in lockstep. Catches silent state regressions with zero assertions."
            )
        : h.div.class("space-y-1.5").children(
            ...model.diffRows.map((row) =>
              h.button
                .key(String(row.stepIndex))
                .attr("type", "button")
                .on("click", ScoutMessage.SelectedDiffRow({ stepIndex: row.stepIndex }))
                .class(
                  `block w-full cursor-pointer rounded-lg border px-3 py-2 text-left font-mono text-[11px] transition ${
                    selectedRow?.stepIndex === row.stepIndex
                      ? "border-[#ea580c] bg-[#fff4eb]"
                      : row.matched
                        ? "border-[#e7dfd3] bg-[#faf7f2]/70"
                        : "border-[#fecaca] bg-[#fef2f2]/75"
                  }`
                )
                .children(
                  h.div.class("flex items-center justify-between gap-2").children(
                    h.span.class("min-w-0 truncate font-medium text-[#1a1614]").children(
                      `${String(row.stepIndex).padStart(2, "0")}. ${row.label}`
                    ),
                    h.span
                      .class(
                        `shrink-0 whitespace-nowrap font-semibold ${
                          row.matched ? "text-[#15803d]" : "text-[#b91c1c]"
                        }`
                      )
                      .children(row.matched ? "MATCH" : "DIVERGED")
                  ),
                  h.div.class("mt-0.5 truncate text-[10.5px] text-[#575049]").children(row.diffSummary)
                )
            )
          ),
      model.diffShrunkLabels.length > 0
        ? h.div.class("rounded-lg border border-[#fed7aa] bg-[#fff4eb]/70 px-3 py-2.5 font-mono text-[11px] text-[#9a3412]").children(
            `Minimal divergence (${model.diffRawSteps} -> ${model.diffShrunkLabels.length} step): ${model.diffShrunkLabels.join(" -> ")}`
          )
        : h.span.class("hidden").children(),
      selectedRow && !selectedRow.matched
        ? h.pre
            .class("max-h-[190px] overflow-auto rounded-lg border border-[#ded5c7] bg-[#141312] p-3.5 font-mono text-[11px] leading-5 text-[#faf7f2]")
            .children(...renderTokens(h, tokenizeJson(selectedRow.diffsJson)))
        : h.span.class("hidden").children()
    )
  )
}

const renderSpecPane = (h: H, model: ScoutModelType) => {
  const isConforming = model.specConformStatus === "conforms"
  const hasRun = model.specConformStatus !== null

  return h.section.class("overflow-hidden rounded-xl border border-[#ded5c7] bg-white").children(
    h.div.class("flex flex-wrap items-center justify-between gap-2 border-b border-[#ded5c7] bg-[#f7f2ea] px-4 py-2.5").children(
      h.div.class("flex items-center gap-2").children(
        h.span.class("font-mono text-[11px] font-semibold uppercase tracking-wider text-[#1a1614]").children(
          "TLA+ SPEC + CONFORMANCE ORACLE"
        ),
        h.span.class("rounded bg-[#e7dfd3] px-1.5 py-0.5 font-mono text-[10px] text-[#575049]").children(
          "everystate WASM"
        )
      ),
      h.button
        .attr("type", "button")
        .attr("data-testid", "run-spec-btn")
        .attr("disabled", model.isRunningSpec ? "true" : undefined)
        .on("click", ScoutMessage.ClickedRunSpec())
        .class(
          `cursor-pointer rounded-md px-3.5 py-1.5 font-mono text-xs font-medium text-white transition ${
            model.isRunningSpec ? "bg-[#ea580c]/60" : "bg-[#ea580c] hover:bg-[#c2410c]"
          }`
        )
        .children(model.isRunningSpec ? "Checking TLA+..." : "▶ Check Spec + Fuzz Live")
    ),
    h.div.class("grid grid-cols-4 divide-x divide-[#e7dfd3] border-b border-[#e7dfd3] bg-[#faf7f2] font-mono").children(
      h.div.class("px-3 py-2").children(
        h.div.class("text-[10px] tracking-wider text-[#8a7f74]").children("SPEC STATES"),
        h.div.class("mt-0.5 text-sm font-semibold text-[#1a1614]").children(
          model.specCheckStatus ? `${model.specDistinctStates} ${model.specCheckStatus.toUpperCase()}` : "—"
        )
      ),
      h.div.class("px-3 py-2").children(
        h.div.class("text-[10px] tracking-wider text-[#8a7f74]").children("LIVE TRACE"),
        h.div
          .class(
            `mt-0.5 text-sm font-semibold ${
              !hasRun ? "text-[#1a1614]" : isConforming ? "text-[#15803d]" : "text-[#b91c1c]"
            }`
          )
          .children(model.specConformStatus ? model.specConformStatus.toUpperCase() : "—")
      ),
      h.div.class("px-3 py-2").children(
        h.div.class("text-[10px] tracking-wider text-[#8a7f74]").children("MATCHED"),
        h.div.class("mt-0.5 text-sm font-semibold text-[#1a1614]").children(
          hasRun ? `${model.specMatched}/${model.specObservations}` : "—"
        )
      ),
      h.div.class("px-3 py-2").children(
        h.div.class("text-[10px] tracking-wider text-[#8a7f74]").children("SHRUNK"),
        h.div.class("mt-0.5 text-sm font-semibold text-[#c2410c]").children(
          model.specShrunkLabels.length > 0
            ? `${model.specRawSteps} -> ${model.specShrunkLabels.length} step`
            : hasRun
              ? "0 bugs"
              : "—"
        )
      )
    ),
    h.div.class("space-y-4 p-4").children(
      model.specError
        ? h.div
            .class("rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2.5 font-mono text-xs text-[#b91c1c]")
            .children(model.specError)
        : h.span.class("hidden").children(),
      !hasRun
        ? h.div
            .class("rounded-lg border border-dashed border-[#ded5c7] bg-[#faf7f2] px-4 py-4 font-mono text-xs leading-5 text-[#575049]")
            .children(
              "Runs everystate.check() on Checkout.tla in-browser (WASM, no Java), fuzzes the live preview with faults & concurrency, checks the recorded trace with everystate.conform(), and replays broken-model counterexamples against the live app. Toggle the 4 bugs on the left to watch CONFORMS vs MISMATCH."
            )
        : h.div.class("space-y-3").children(
            h.div
              .class(
                `rounded-lg border px-3.5 py-3 font-mono text-xs ${
                  isConforming
                    ? "border-[#bbf7d0] bg-[#f0fdf4] text-[#166534]"
                    : "border-[#fecaca] bg-[#fef2f2] text-[#991b1b]"
                }`
              )
              .children(
                h.div.class("flex flex-wrap items-center justify-between gap-2 font-semibold").children(
                  h.span.children(
                    isConforming
                      ? `CONFORMS — ${model.specMatched}/${model.specObservations} live observations match Checkout.tla`
                      : `MISMATCH at line ${model.specFailingLine ?? "?"} (${model.specMatched}/${model.specObservations} matched)`
                  ),
                  h.span.class("text-[10.5px] opacity-80").children(
                    `${model.specCheckMs}ms check · ${model.specDurationMs ?? 0}ms total`
                  )
                ),
                model.specMessage
                  ? h.div.class("mt-1 text-[11px] opacity-90").children(model.specMessage)
                  : h.span.class("hidden").children(),
                ...model.specNearestSummary.map((line) =>
                  h.div.class("mt-1.5 rounded bg-white/80 px-2 py-1 text-[11px] font-medium text-[#9a3412]").children(
                    `nearest: ${line}`
                  )
                ),
                model.specShrunkLabels.length > 0
                  ? h.div.class("mt-1.5 text-[11px] text-[#7c2d12]").children(
                      `shrunk (${model.specRawSteps} -> ${model.specShrunkLabels.length} step, ${model.specShrinkAttempts} replays): ${model.specShrunkLabels.join(" -> ")}`
                    )
                  : h.span.class("hidden").children()
              ),
            model.specGuidedRows.length > 0
              ? h.div.class("space-y-1.5").children(
                  h.div.class("font-mono text-[10px] font-semibold uppercase tracking-wider text-[#8a7f74]").children(
                    "SPEC-GUIDED CHAOS REPLAY (BROKEN .CFG -> LIVE SCOUT -> SAFE .TLA)"
                  ),
                  ...model.specGuidedRows.map((row) =>
                    h.div
                      .key(row.id)
                      .class(
                        `rounded-lg border px-3 py-2 font-mono text-[11px] ${
                          row.reproducedBug
                            ? "border-[#fed7aa] bg-[#fff4eb]/80"
                            : "border-[#bbf7d0] bg-[#f0fdf4]/70"
                        }`
                      )
                      .children(
                        h.div.class("flex items-center justify-between gap-2").children(
                          h.span.class("min-w-0 truncate font-medium text-[#1a1614]").children(row.label),
                          h.span
                            .class(
                              `shrink-0 whitespace-nowrap font-semibold ${
                                row.reproducedBug ? "text-[#c2410c]" : "text-[#15803d]"
                              }`
                            )
                            .children(row.reproducedBug ? "REPRODUCED LIVE" : "CONFORMS (SAFE)")
                        ),
                        h.div.class("mt-0.5 truncate text-[10.5px] text-[#575049]").children(
                          `replay: ${row.replayLabels.join(" -> ")}`
                        ),
                        h.div.class("mt-0.5 truncate text-[10.5px] text-[#78716c]").children(row.nearestSummary)
                      )
                  )
                )
              : h.span.class("hidden").children(),
            model.specTraceRows.length > 0
              ? h.div.class("space-y-1.5").children(
                  h.div.class("font-mono text-[10px] font-semibold uppercase tracking-wider text-[#8a7f74]").children(
                    "LIVE OBSERVATION TRACE (JSONL -> EVERYSTATE CONFORM)"
                  ),
                  h.div
                    .class("max-h-[165px] space-y-1 overflow-auto rounded-lg border border-[#ded5c7] bg-[#141312] p-3 font-mono text-[10.5px] leading-5")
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
                )
              : h.span.class("hidden").children()
          ),
      h.div.class("space-y-1.5").children(
        h.div.class("flex items-center justify-between font-mono text-[10px] font-semibold uppercase tracking-wider text-[#8a7f74]").children(
          h.span.children("CHECKOUT.TLA (SHARED DESIGN + LIVE CONFORMANCE CONTRACT)"),
          h.button
            .attr("type", "button")
            .on("click", ScoutMessage.ClickedCopy({ key: "tla", text: CHECKOUT_TLA_SOURCE }))
            .class("cursor-pointer rounded border border-[#ded5c7] bg-[#faf7f2] px-2 py-0.5 text-[10px] text-[#575049] hover:border-[#ea580c]")
            .children(model.copiedKey === "tla" ? "Copied" : "Copy .tla")
        ),
        h.pre
          .class("max-h-[210px] overflow-auto rounded-lg border border-[#ded5c7] bg-[#141312] p-3.5 font-mono text-[11px] leading-5 text-[#faf7f2]")
          .children(...renderTokens(h, tokenizeTla(CHECKOUT_TLA_SOURCE)))
      )
    )
  )
}

const ScoutAppBase = ScoutDef.make({
  init: ($) => {
    const model = initialModel()
    syncLatestModel(model)
    return $.set(model).run(InitScout.make({}))
  },

  subscriptions: () => [BridgeSubscription],

  head: () => [Head.title("scout — Autonomous WebMCP bug hunter for preview deploys")],

  update: {
    InitializedHosts: ($, { hosts }) => {
      const next = $.evolve({ mountedHosts: hosts })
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
      const prices = computePrices($.model.billingCycle, $.model.appliedCoupon, bugSilentPayload)
      const next = $.evolve({
        bugSilentPayload,
        bugStaleRace,
        bugSwallowed500,
        bugDoubleSubmit,
        ...prices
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
      h.header.class("border-b border-[#ded5c7] bg-[#faf7f2]/95").children(
        h.div.class("mx-auto max-w-6xl px-4 py-6 sm:px-6").children(
          h.div.class("flex flex-wrap items-end justify-between gap-4").children(
            h.div.class("max-w-2xl").children(
              h.div.class("flex items-center gap-2.5").children(
                h.img
                  .attr("src", "/brand/scout-mark.svg")
                  .attr("alt", "scout")
                  .attr("width", "26")
                  .attr("height", "26")
                  .class("rounded-md"),
                h.span.class("font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#ea580c]").children(
                  "SCOUT · AUTONOMOUS WEBMCP BUG HUNTER"
                )
              ),
              h.h1.class("mt-2 text-3xl font-semibold tracking-[-0.03em] text-[#1a1614] sm:text-4xl").children(
                "Fuzz the state machine, not the pixels."
              ),
              h.p.class("mt-2 text-sm leading-6 text-[#575049]").children(
                "Expose typed actions, state hashes, invariants, and fetch fault injection on preview deploys. Autonomous agents explore the state graph, inject races and 500s, diff main vs pr-42 in lockstep, and shrink crashes to minimal repros."
              )
            ),
            h.div.class("inline-flex rounded-lg border border-[#ded5c7] bg-white p-1 font-mono text-xs").children(
              h.button
                .attr("type", "button")
                .attr("data-testid", "tab-hunter")
                .on("click", ScoutMessage.SwitchedTab({ tab: "hunter" }))
                .class(
                  `cursor-pointer rounded-md px-3 py-1.5 transition ${
                    model.activeTab === "hunter"
                      ? "bg-[#1a1614] font-medium text-white"
                      : "text-[#575049] hover:text-[#1a1614]"
                  }`
                )
                .children("State-Graph Fuzzer"),
              h.button
                .attr("type", "button")
                .attr("data-testid", "tab-diff")
                .on("click", ScoutMessage.SwitchedTab({ tab: "diff" }))
                .class(
                  `cursor-pointer rounded-md px-3 py-1.5 transition ${
                    model.activeTab === "diff"
                      ? "bg-[#1a1614] font-medium text-white"
                      : "text-[#575049] hover:text-[#1a1614]"
                  }`
                )
                .children("Diff Oracle"),
              h.button
                .attr("type", "button")
                .attr("data-testid", "tab-spec")
                .on("click", ScoutMessage.SwitchedTab({ tab: "spec" }))
                .class(
                  `cursor-pointer rounded-md px-3 py-1.5 transition ${
                    model.activeTab === "spec"
                      ? "bg-[#1a1614] font-medium text-white"
                      : "text-[#575049] hover:text-[#1a1614]"
                  }`
                )
                .children("TLA+ Spec")
            )
          )
        )
      ),
      h.main.class("mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6").children(
        h.div.class("grid gap-6 lg:grid-cols-2 lg:items-start").children(
          renderPreviewPane(h, model),
          model.activeTab === "hunter"
            ? renderHunterPane(h, model)
            : model.activeTab === "diff"
              ? renderDiffPane(h, model)
              : renderSpecPane(h, model)
        ),
        h.section.class("overflow-hidden rounded-xl border border-[#ded5c7] bg-white").children(
          h.div.class("flex flex-wrap items-center justify-between gap-2 border-b border-[#ded5c7] bg-[#f7f2ea] px-4 py-2.5").children(
            h.span.class("font-mono text-[11px] font-semibold uppercase tracking-wider text-[#1a1614]").children(
              "HEADLESS CLI FOR CI & AGENT SWARMS"
            ),
            h.button
              .attr("type", "button")
              .on("click", ScoutMessage.ClickedCopy({ key: "cli", text: CLI_SNIPPET }))
              .class(
                "cursor-pointer rounded border border-[#ded5c7] bg-white px-2.5 py-1 font-mono text-[11px] text-[#575049] hover:border-[#ea580c]"
              )
              .children(model.copiedKey === "cli" ? "Copied" : "Copy commands")
          ),
          h.pre
            .class("overflow-x-auto bg-[#141312] px-5 py-4 font-mono text-xs leading-6 text-[#86efac]")
            .children(CLI_SNIPPET)
        ),
        h.section.class("overflow-hidden rounded-xl border border-[#ded5c7] bg-white").children(
          h.div.class("flex flex-wrap items-center justify-between gap-2 border-b border-[#ded5c7] bg-[#f7f2ea] px-4 py-2.5").children(
            h.span.class("font-mono text-[11px] font-semibold uppercase tracking-wider text-[#1a1614]").children(
              "DROP-IN PREVIEW CONTRACT (STRIPPED IN PROD · SECRETS REDACTED)"
            ),
            h.button
              .attr("type", "button")
              .on("click", ScoutMessage.ClickedCopy({ key: "snippet", text: DROP_IN_SNIPPET }))
              .class(
                "cursor-pointer rounded border border-[#ded5c7] bg-white px-2.5 py-1 font-mono text-[11px] text-[#575049] hover:border-[#ea580c]"
              )
              .children(model.copiedKey === "snippet" ? "Copied" : "Copy snippet")
          ),
          h.pre
            .class("overflow-x-auto bg-[#141312] p-5 font-mono text-xs leading-6 text-[#faf7f2]")
            .children(...renderTokens(h, tokenizeTs(DROP_IN_SNIPPET)))
        )
      )
    )
})

const CommandHandlers = Layer.mergeAll(
  InitScout.layer,
  FetchCatalogCmd.layer,
  RunHunterCmd.layer,
  RunDiffCmd.layer,
  RunSpecCmd.layer,
  CopyTextCmd.layer
)

export const ScoutApp = ScoutAppBase.pipe(Component.provide(CommandHandlers))
