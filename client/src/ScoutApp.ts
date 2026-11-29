import { Component, Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Layer } from "effect"
import { MEASURED_BENCHMARK } from "./benchData"
import { tokenizeJson, tokenizeMarkdown, tokenizeTs, type CodeToken } from "./highlight"
import {
  CopyText,
  INITIAL_MODEL,
  InitScout,
  LoadCatalog,
  RunFullScoutSweep,
  RunWebMcpTool,
  ScoutMessage,
  ScoutModel,
  scoutBridgeSubscription,
  syncLiveModel,
  type FilterTag
} from "./runtime"

const ScoutDef = Html.component({
  name: "ScoutApp",
  model: ScoutModel,
  message: ScoutMessage
})

type H = Parameters<Parameters<typeof ScoutDef.fragment>[0]>[0]

const DROP_IN_SNIPPET = `import { mountScoutDiagnostics } from "@acoyfellow/scout"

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
        actual: \`\${store.uiTotalCents} vs \${store.payloadChargeCents}\`,
        detail: "Verify visible discount reached checkout payload"
      })
    }
  ]
})`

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

const computeTotals = (
  basePriceCents: number,
  appliedCoupon: string | null,
  bugSilentPayload: boolean
): { uiTotalCents: number; payloadChargeCents: number } => {
  if (appliedCoupon && appliedCoupon.toUpperCase() === "SAVE50") {
    const discounted = Math.round(basePriceCents / 2)
    return {
      uiTotalCents: discounted,
      payloadChargeCents: bugSilentPayload ? basePriceCents : discounted
    }
  }
  return {
    uiTotalCents: basePriceCents,
    payloadChargeCents: basePriceCents
  }
}

const bugSwitch = (
  h: H,
  label: string,
  active: boolean,
  bug: "silentPayload" | "api500" | "overflow"
) =>
  h.button
    .attr("type", "button")
    .on("click", ScoutMessage.ToggledBug({ bug }))
    .class(
      `cursor-pointer inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] transition ${
        active
          ? "border-[#dc2626]/40 bg-[#fef2f2] text-[#b91c1c]"
          : "border-[#ded5c7] bg-white text-[#575049] hover:border-[#c8bcb0]"
      }`
    )
    .children(
      h.span
        .class(`inline-block h-1.5 w-1.5 rounded-full ${active ? "bg-[#dc2626]" : "bg-[#15803d]"}`)
        .children(),
      label
    )

const benchmarkCard = (h: H) => {
  const b = MEASURED_BENCHMARK
  const hasReal = b.measuredAt !== "pending-local-run"
  return h.section
    .class("mx-auto max-w-[1160px] px-5 pt-6 sm:px-8")
    .children(
      h.div
        .class("grid gap-4 rounded-xl border border-[#c8bcb0] bg-white p-5 shadow-sm md:grid-cols-2")
        .children(
          h.div
            .class("rounded-lg border border-[#ded5c7] bg-[#faf7f2] p-4")
            .children(
              h.div
                .class("flex items-center justify-between font-mono text-[11px] text-[#575049]")
                .children(
                  h.span.class("font-semibold uppercase").children("Arm A · Playwright DOM / Visual"),
                  h.span.children(hasReal ? `${b.domAgent.durationMs}ms · ${b.domAgent.steps} steps` : "run npm run bench")
                ),
              h.div
                .class("mt-2 flex items-baseline gap-2")
                .children(
                  h.span.class("font-mono text-2xl font-semibold text-[#b91c1c]").children(
                    `${b.domAgent.bugsFound}/${b.domAgent.totalBugs}`
                  ),
                  h.span.class("text-xs text-[#575049]").children("bugs caught on the exact same preview")
                ),
              h.p.class("mt-2 text-xs leading-5 text-[#575049]").children(
                b.domAgent.missed.length > 0
                  ? `Missed: ${b.domAgent.missed.join(", ")}. Visible DOM shows $24.50 and empty list.`
                  : "Clicks UI controls and inspects visible DOM text."
              )
            ),
          h.div
            .class("rounded-lg border border-[#ea580c] bg-[#fff4eb]/60 p-4")
            .children(
              h.div
                .class("flex items-center justify-between font-mono text-[11px] text-[#c2410c]")
                .children(
                  h.span.class("font-semibold uppercase").children("Arm B · Scout WebMCP Diagnostics"),
                  h.span.children(hasReal ? `${b.scoutAgent.durationMs}ms · ${b.scoutAgent.steps} calls` : "run npm run bench")
                ),
              h.div
                .class("mt-2 flex items-baseline gap-2")
                .children(
                  h.span.class("font-mono text-2xl font-semibold text-[#15803d]").children(
                    `${b.scoutAgent.bugsFound}/${b.scoutAgent.totalBugs}`
                  ),
                  h.span.class("text-xs text-[#1a1614]").children("bugs caught + exact state diff + repro ticket")
                ),
              h.p.class("mt-2 text-xs leading-5 text-[#575049]").children(
                b.scoutAgent.caught.length > 0
                  ? `Caught: ${b.scoutAgent.caught.join(", ")}. Zero local dev boot.`
                  : "Calls typed WebMCP diagnostics directly on the preview URL."
              )
            )
        )
    )
}

const previewPane = (h: H, model: ScoutModel) =>
  h.div
    .class("flex flex-col overflow-hidden rounded-xl border border-[#c8bcb0] bg-white shadow-sm")
    .children(
      h.div
        .class("flex flex-wrap items-center justify-between gap-2 border-b border-[#ded5c7] bg-[#f3ede3]/60 px-4 py-3")
        .children(
          h.div.class("flex items-center gap-2 font-mono text-xs").children(
            h.span.class("inline-block h-2 w-2 rounded-full bg-[#ea580c]").children(),
            h.span.class("font-semibold text-[#1a1614]").children("pr-42.acme-checkout.pages.dev")
          ),
          h.span.class("font-mono text-[10.5px] text-[#575049]").children("LIVE PREVIEW TARGET")
        ),
      h.div
        .class("flex flex-wrap items-center gap-2 border-b border-[#ded5c7] bg-[#faf7f2] px-4 py-2.5")
        .children(
          h.span.class("font-mono text-[10.5px] font-semibold uppercase text-[#8a7f74]").children("Seed bugs:"),
          bugSwitch(h, "Silent payload", model.bugSilentPayload, "silentPayload"),
          bugSwitch(h, "Swallowed 500", model.bugApi500, "api500"),
          bugSwitch(h, "Overflow", model.bugOverflow, "overflow")
        ),
      h.div
        .attr("id", "preview-frame")
        .class("flex-1 overflow-x-auto p-5")
        .children(
          h.div
            .class(
              model.bugOverflow
                ? "mb-4 w-[760px] rounded-lg border border-[#fed7aa] bg-[#fff4eb] px-3.5 py-2 font-mono text-xs text-[#c2410c]"
                : "mb-4 w-full rounded-lg border border-[#fed7aa] bg-[#fff4eb] px-3.5 py-2 font-mono text-xs text-[#c2410c]"
            )
            .children("PR #42 Preview Banner · Use code SAVE50 for 50% off Pro Workspace"),
          h.div
            .class("rounded-lg border border-[#ded5c7] bg-[#faf7f2] p-4")
            .children(
              h.div
                .class("flex items-baseline justify-between")
                .children(
                  h.div.children(
                    h.div.class("text-sm font-semibold text-[#1a1614]").children("Pro Workspace"),
                    h.div.class("text-xs text-[#575049]").children("Unlimited preview environments + edge logs")
                  ),
                  h.div
                    .attr("data-testid", "ui-total")
                    .class("font-mono text-xl font-semibold text-[#1a1614]")
                    .children(formatDollars(model.uiTotalCents))
                ),
              h.div
                .class("mt-3 flex gap-2")
                .children(
                  h.input
                    .attr("type", "text")
                    .attr("aria-label", "Promo code")
                    .value(model.promoInput)
                    .on("input", ({ value }: { readonly value: string }) =>
                      ScoutMessage.UpdatedPromoInput({ value })
                    )
                    .class(
                      "min-w-0 flex-1 rounded-md border border-[#ded5c7] bg-white px-3 py-1.5 font-mono text-xs text-[#1a1614] focus:border-[#ea580c] focus:outline-none"
                    ),
                  h.button
                    .attr("type", "button")
                    .attr("data-testid", "apply-coupon")
                    .on("click", ScoutMessage.AppliedCoupon({ code: model.promoInput }))
                    .class(
                      "cursor-pointer rounded-md bg-[#1a1614] px-3.5 py-1.5 font-mono text-xs font-semibold text-white transition hover:bg-[#332c28]"
                    )
                    .children("Apply")
                ),
              model.appliedCoupon
                ? h.div
                    .class("mt-2 flex items-center justify-between font-mono text-[11px] text-[#15803d]")
                    .children(
                      h.span.children(`Coupon ${model.appliedCoupon} applied`),
                      h.span.class("text-[#8a7f74]").children("Looks fine visually")
                    )
                : h.span.class("hidden").children()
            ),
          h.div
            .class("mt-5")
            .children(
              h.div
                .class("mb-2.5 flex items-center justify-between")
                .children(
                  h.span.class("font-mono text-[11px] font-semibold uppercase text-[#575049]").children("Add-ons"),
                  h.div.class("flex gap-1.5").children(
                    ...(["all", "pro", "security"] as const).map((tag) =>
                      h.button
                        .attr("type", "button")
                        .attr("data-testid", `filter-${tag}`)
                        .on("click", ScoutMessage.SelectedFilter({ tag }))
                        .class(
                          `cursor-pointer rounded-md border px-2.5 py-1 font-mono text-[11px] transition ${
                            model.selectedTag === tag
                              ? "border-[#ea580c] bg-[#ea580c] text-white"
                              : "border-[#ded5c7] bg-white text-[#575049] hover:border-[#c8bcb0]"
                          }`
                        )
                        .children(tag)
                    )
                  )
                ),
              model.catalogLoading
                ? h.div.class("rounded-lg border border-[#ded5c7] p-4 font-mono text-xs text-[#8a7f74]").children(
                    "Loading add-ons..."
                  )
                : model.catalogItems.length === 0
                  ? h.div
                      .attr("data-testid", "empty-catalog")
                      .class("rounded-lg border border-[#ded5c7] bg-[#faf7f2] p-4 text-xs text-[#575049]")
                      .children("No add-ons match this filter.")
                  : h.div.class("space-y-2").children(
                      ...model.catalogItems.map((item) =>
                        h.div
                          .class("flex items-center justify-between rounded-lg border border-[#ded5c7] bg-white px-3.5 py-2.5 text-xs")
                          .children(
                            h.span.class("font-medium text-[#1a1614]").children(item.name),
                            h.span.class("font-mono text-[#575049]").children(`${formatDollars(item.priceCents)}/mo`)
                          )
                      )
                    )
            )
        )
    )

const inspectorPane = (h: H, model: ScoutModel) => {
  const selectedTrace =
    model.traces.find((tr) => tr.id === model.selectedTraceId) ??
    model.traces[model.traces.length - 1] ??
    null
  const failingCount = model.invariants.filter((i) => !i.ok).length

  return h.div
    .class("flex flex-col overflow-hidden rounded-xl border border-[#c8bcb0] bg-white shadow-sm")
    .children(
      h.div
        .class("flex flex-wrap items-center justify-between gap-2 border-b border-[#ded5c7] bg-[#f3ede3]/60 px-4 py-3")
        .children(
          h.div.class("flex items-center gap-2 font-mono text-xs").children(
            h.span.class("font-semibold text-[#ea580c]").children("WEBMCP DIAGNOSTICS"),
            h.span.class("text-[#8a7f74]").children(
              model.sweepMs !== null ? `· ${model.sweepMs}ms` : "· 5 tools registered"
            )
          ),
          h.div.class("flex items-center gap-2").children(
            h.button
              .attr("type", "button")
              .attr("data-testid", "run-scout")
              .on("click", ScoutMessage.ClickedRunSweep())
              .class(
                "cursor-pointer rounded-md bg-[#ea580c] px-3 py-1.5 font-mono text-xs font-semibold text-white transition hover:bg-[#c2410c]"
              )
              .children(model.scoutRunning ? "Running..." : "▶ Run Scout"),
            h.button
              .attr("type", "button")
              .on("click", ScoutMessage.ResetPreview())
              .class(
                "cursor-pointer rounded-md border border-[#ded5c7] bg-white px-2.5 py-1.5 font-mono text-xs text-[#575049] hover:border-[#c8bcb0]"
              )
              .children("↺")
          )
        ),
      h.div
        .class("flex flex-wrap gap-1.5 border-b border-[#ded5c7] bg-[#faf7f2] px-4 py-2.5")
        .children(
          ...(["diag_invariants", "diag_health", "diag_state", "diag_action", "diag_repro_ticket"] as const).map(
            (tool) =>
              h.button
                .attr("type", "button")
                .on("click", ScoutMessage.ClickedInvokeTool({ tool }))
                .class(
                  "cursor-pointer rounded-md border border-[#ded5c7] bg-white px-2.5 py-1 font-mono text-[11px] text-[#1a1614] transition hover:border-[#ea580c] hover:text-[#c2410c]"
                )
                .children(tool)
          )
        ),
      h.div
        .class("space-y-4 p-5")
        .children(
          h.div.children(
            h.div.class("mb-2 flex items-center justify-between font-mono text-[11px]").children(
              h.span.class("font-semibold uppercase text-[#575049]").children("Live Invariants"),
              h.span
                .class(failingCount > 0 ? "font-semibold text-[#b91c1c]" : "text-[#15803d]")
                .children(
                  model.invariants.length === 0
                    ? "Click Run Scout to inspect"
                    : failingCount > 0
                      ? `${failingCount} failing`
                      : "All passing"
                )
            ),
            model.invariants.length === 0
              ? h.div
                  .class("plate-grid rounded-lg border border-dashed border-[#c8bcb0] p-4 font-mono text-xs text-[#575049]")
                  .children("Press ▶ Run Scout (or any tool pill above) to run live WebMCP calls against the preview on the left.")
              : h.div.class("space-y-2").children(
                  ...model.invariants.map((inv) =>
                    h.div
                      .class(
                        `rounded-lg border px-3 py-2 text-xs ${
                          inv.ok
                            ? "border-[#15803d]/30 bg-[#ecfdf5]/60 text-[#1a1614]"
                            : "border-[#dc2626]/40 bg-[#fef2f2] text-[#1a1614]"
                        }`
                      )
                      .children(
                        h.div.class("flex items-center justify-between gap-2 font-mono text-[11px]").children(
                          h.span.class("min-w-0 truncate font-semibold").children(inv.id),
                          h.span
                            .class(
                              `shrink-0 whitespace-nowrap ${inv.ok ? "text-[#15803d]" : "font-semibold text-[#b91c1c]"}`
                            )
                            .children(inv.ok ? "PASS" : `FAIL · ${inv.severity}`)
                        ),
                        h.div.class("mt-1 text-[11.5px] leading-snug text-[#575049]").children(inv.detail)
                      )
                  )
                )
          ),
          model.traces.length > 0
            ? h.div.children(
                h.div.class("mb-1.5 font-mono text-[11px] font-semibold uppercase text-[#575049]").children(
                  `WebMCP Call Trace (${model.traces.length})`
                ),
                h.div.class("mb-2 flex flex-wrap gap-1.5").children(
                  ...model.traces.map((tr) =>
                    h.button
                      .attr("type", "button")
                      .on("click", ScoutMessage.SelectedTrace({ id: tr.id }))
                      .class(
                        `cursor-pointer rounded border px-2 py-1 font-mono text-[10.5px] transition ${
                          selectedTrace?.id === tr.id
                            ? "border-[#ea580c] bg-[#ea580c] text-white"
                            : tr.ok
                              ? "border-[#ded5c7] bg-[#faf7f2] text-[#1a1614]"
                              : "border-[#dc2626]/40 bg-[#fef2f2] text-[#b91c1c]"
                        }`
                      )
                      .children(`${tr.tool} · ${tr.durationMs}ms`)
                  )
                ),
                selectedTrace
                  ? h.pre
                      .class(
                        "max-h-[220px] overflow-auto rounded-lg border border-[#ded5c7] bg-[#141312] p-3.5 font-mono text-[11px] leading-5 text-[#faf7f2]"
                      )
                      .children(...renderTokens(h, tokenizeJson(selectedTrace.outputJson)))
                  : h.span.class("hidden").children()
              )
            : h.span.class("hidden").children(),
          model.ticketMarkdown
            ? h.div.children(
                h.div.class("mb-1.5 flex items-center justify-between").children(
                  h.span.class("font-mono text-[11px] font-semibold uppercase text-[#ea580c]").children(
                    "Generated Repro Ticket"
                  ),
                  h.button
                    .attr("type", "button")
                    .on(
                      "click",
                      ScoutMessage.ClickedCopy({ key: "ticket", text: model.ticketMarkdown })
                    )
                    .class(
                      "cursor-pointer rounded border border-[#ded5c7] bg-white px-2.5 py-1 font-mono text-[10.5px] text-[#575049] hover:border-[#ea580c]"
                    )
                    .children(model.copiedKey === "ticket" ? "Copied" : "Copy markdown")
                ),
                h.div
                  .class(
                    "max-h-[190px] overflow-auto rounded-lg border border-[#fed7aa] bg-[#fff4eb]/55 p-3.5 font-mono text-[11px] leading-5"
                  )
                  .children(...renderMarkdown(h, model.ticketMarkdown))
              )
            : h.span.class("hidden").children()
        )
    )
}

const ScoutAppBase = ScoutDef.make({
  init: ($) => {
    syncLiveModel(INITIAL_MODEL)
    return $.set(INITIAL_MODEL)
      .run(InitScout.make({}))
      .run(LoadCatalog.make({ tag: "all", failApi500: true }))
  },

  subscriptions: () => [scoutBridgeSubscription],

  head: () => [Head.title("scout — WebMCP diagnostics on preview URLs")],

  update: {
    InitializedHosts: ($, { hosts }) => {
      const next = $.evolve({ mountedHosts: hosts })
      syncLiveModel(next.model)
      return next
    },
    ToggledBug: ($, { bug }) => {
      const bugSilentPayload = bug === "silentPayload" ? !$.model.bugSilentPayload : $.model.bugSilentPayload
      const bugApi500 = bug === "api500" ? !$.model.bugApi500 : $.model.bugApi500
      const bugOverflow = bug === "overflow" ? !$.model.bugOverflow : $.model.bugOverflow
      const totals = computeTotals($.model.basePriceCents, $.model.appliedCoupon, bugSilentPayload)
      const next = $.evolve({
        bugSilentPayload,
        bugApi500,
        bugOverflow,
        uiTotalCents: totals.uiTotalCents,
        payloadChargeCents: totals.payloadChargeCents
      })
      syncLiveModel(next.model)
      return bug === "api500"
        ? next.run(LoadCatalog.make({ tag: $.model.selectedTag, failApi500: bugApi500 }))
        : next
    },
    UpdatedPromoInput: ($, { value }) => {
      const next = $.evolve({ promoInput: value })
      syncLiveModel(next.model)
      return next
    },
    AppliedCoupon: ($, { code }) => {
      const clean = code.trim() || "SAVE50"
      const totals = computeTotals($.model.basePriceCents, clean, $.model.bugSilentPayload)
      const next = $.evolve({
        promoInput: clean,
        appliedCoupon: clean,
        uiTotalCents: totals.uiTotalCents,
        payloadChargeCents: totals.payloadChargeCents
      })
      syncLiveModel(next.model)
      return next
    },
    SelectedFilter: ($, { tag }) => {
      const next = $.evolve({ selectedTag: tag, catalogLoading: true })
      syncLiveModel(next.model)
      return next.run(LoadCatalog.make({ tag, failApi500: $.model.bugApi500 }))
    },
    LoadedCatalog: ($, { items }) => {
      const next = $.evolve({ catalogItems: items, catalogLoading: false })
      syncLiveModel(next.model)
      return next
    },
    ResetPreview: ($) => {
      const next = $.evolve({
        appliedCoupon: null,
        uiTotalCents: $.model.basePriceCents,
        payloadChargeCents: $.model.basePriceCents,
        selectedTag: "all" as FilterTag,
        catalogLoading: true,
        sweepMs: null,
        invariants: [],
        traces: [],
        selectedTraceId: null,
        ticketMarkdown: ""
      })
      syncLiveModel(next.model)
      return next.run(LoadCatalog.make({ tag: "all", failApi500: $.model.bugApi500 }))
    },
    ClickedRunSweep: ($) => {
      const next = $.evolve({ scoutRunning: true })
      syncLiveModel(next.model)
      return next.run(RunFullScoutSweep.make({}))
    },
    FinishedSweep: ($, { sweepMs, invariants, traces, ticketMarkdown }) => {
      const next = $.evolve({
        scoutRunning: false,
        sweepMs,
        invariants,
        traces,
        selectedTraceId: traces[traces.length - 1]?.id ?? null,
        ticketMarkdown
      })
      syncLiveModel(next.model)
      return next
    },
    ClickedInvokeTool: ($, { tool }) => $.run(RunWebMcpTool.make({ tool })),
    FinishedToolCall: ($, { trace, invariants, ticketMarkdown }) => {
      const traces = [...$.model.traces, trace].slice(-12)
      const next = $.evolve({
        traces,
        selectedTraceId: trace.id,
        invariants,
        ticketMarkdown: ticketMarkdown ?? $.model.ticketMarkdown
      })
      syncLiveModel(next.model)
      return next
    },
    SelectedTrace: ($, { id }) => $.evolve({ selectedTraceId: id }),
    ClickedCopy: ($, { key, text }) => $.evolve({ copiedKey: key }).run(CopyText.make({ text })),
    ClearedCopy: ($) => $.evolve({ copiedKey: null })
  },

  view: (h, model) =>
    h.div
      .class("min-h-screen bg-[#faf7f2] text-[#1a1614] pb-16")
      .children(
        h.header
          .class("border-b border-[#ded5c7] bg-[#faf7f2]/95")
          .children(
            h.div
              .class("mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-4 px-5 py-6 sm:px-8")
              .children(
                h.div.class("max-w-2xl").children(
                  h.div.class("flex items-center gap-2.5").children(
                    h.img
                      .attr("src", "/brand/scout-mark.svg")
                      .attr("alt", "scout")
                      .attr("width", "26")
                      .attr("height", "26")
                      .class("rounded-md"),
                    h.span.class("font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#ea580c]").children(
                      "SCOUT · PREVIEW WEBMCP DIAGNOSTICS"
                    )
                  ),
                  h.h1.class("mt-2 text-3xl font-semibold tracking-[-0.03em] text-[#1a1614] sm:text-4xl").children(
                    "Inspect preview deploys without booting local dev."
                  ),
                  h.p.class("mt-2 text-sm leading-6 text-[#575049]").children(
                    "Register 5 preview-only WebMCP diagnostic tools on your frontend. Connect an agent straight to the preview URL to catch silent state bugs, swallowed HTTP 500s, and layout overflow."
                  )
                ),
                h.div.class("flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#575049]").children(
                  h.span.class("rounded-md border border-[#ded5c7] bg-white px-2.5 py-1.5").children(
                    `Host: ${model.mountedHosts.join(", ") || "mounting"}`
                  ),
                  h.a
                    .attr("href", "/brand/")
                    .class(
                      "rounded-md border border-[#ded5c7] bg-white px-2.5 py-1.5 text-[#1a1614] transition hover:border-[#ea580c] hover:text-[#c2410c]"
                    )
                    .children("Brand")
                )
              )
          ),

        benchmarkCard(h),

        h.main
          .class("mx-auto mt-6 grid max-w-[1160px] gap-6 px-5 sm:px-8 lg:grid-cols-12")
          .children(
            h.div.class("min-w-0 lg:col-span-6").children(previewPane(h, model)),
            h.div.class("min-w-0 lg:col-span-6").children(inspectorPane(h, model))
          ),

        h.section
          .class("mx-auto mt-8 max-w-[1160px] px-5 sm:px-8")
          .children(
            h.div
              .class("overflow-hidden rounded-xl border border-[#c8bcb0] bg-white shadow-sm")
              .children(
                h.div
                  .class("flex items-center justify-between border-b border-[#ded5c7] bg-[#f3ede3]/60 px-5 py-3")
                  .children(
                    h.span.class("font-mono text-xs font-semibold text-[#1a1614]").children(
                      "DROP-IN PREVIEW DIAGNOSTICS (STRIPPED IN PROD · SECRETS REDACTED)"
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

export const ScoutApp = ScoutAppBase.pipe(
  Component.provide(
    Layer.mergeAll(
      InitScout.layer,
      LoadCatalog.layer,
      RunWebMcpTool.layer,
      RunFullScoutSweep.layer,
      CopyText.layer
    )
  )
)
