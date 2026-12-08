import { Component, Head } from "@effect/ui"
import { Html } from "@effect/ui/html"
import { Layer } from "effect"
import { BUILTIN_LAYER_COUNT } from "../../packages/scout/src/layers/catalog"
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
curl --create-dirs -fsSL https://scout.customer0.dev/SKILL.md -o .agents/skills/scout/SKILL.md

# Or point an agent straight at machine-readable docs
https://scout.customer0.dev/llms.txt
https://scout.customer0.dev/SKILL.md`

const AUTH_SNIPPET = `# Reuse an existing logged-in browser via Chrome DevTools Protocol or storage state
npx github:acoyfellow/scout sweep https://pr-42.example.com --cdp http://127.0.0.1:9222 --inject
npx github:acoyfellow/scout sweep https://pr-42.example.com --storage-state auth.json --inject

# Or pass auth headers from environment variables (secrets never enter argv)
npx github:acoyfellow/scout sweep https://pr-42.example.com --header-env "cf-access-token: SCOUT_CF_ACCESS_TOKEN" --inject`

const DROP_IN_SNIPPET = `npx github:acoyfellow/scout sweep https://your-site.com --inject --agent
npx github:acoyfellow/scout verify <finding-id>
npx github:acoyfellow/scout diff-live https://prod.example.com https://pr-42.example.com --inject --agent
npx github:acoyfellow/scout mcp`

const renderGithubIcon = (h: H) =>
  h.svg
    .attrs({
      viewBox: "0 0 24 24",
      width: "18",
      height: "18",
      fill: "currentColor",
      "aria-hidden": "true"
    })
    .children(
      h.path.attr(
        "d",
        "M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"
      )
    )

const renderThemeIcon = (h: H, theme: "dark" | "light") =>
  theme === "dark"
    ? h.svg
        .attrs({
          viewBox: "0 0 24 24",
          width: "17",
          height: "17",
          fill: "none",
          stroke: "currentColor",
          "stroke-width": "1.8",
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          "aria-hidden": "true"
        })
        .children(
          h.circle.attrs({ cx: "12", cy: "12", r: "4" }),
          h.path.attr("d", "M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41")
        )
    : h.svg
        .attrs({
          viewBox: "0 0 24 24",
          width: "17",
          height: "17",
          fill: "none",
          stroke: "currentColor",
          "stroke-width": "1.8",
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
          "aria-hidden": "true"
        })
        .children(h.path.attr("d", "M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"))

const renderHero = (h: H, model: ScoutModelType) =>
  h.section.class("mx-auto max-w-3xl pt-14 pb-10 text-center sm:pt-20 sm:pb-12").children(
    h.h1.class("text-balance text-4xl font-normal leading-[1.06] tracking-[-0.03em] text-[var(--ink)] sm:text-[56px]").children(
      "The bugs your tests click past."
    ),
    h.p.class("mx-auto mt-5 max-w-2xl text-balance text-base leading-relaxed text-[var(--ink-muted)]").children(
      "Scout puts your app in the states that happy-path tests skip and records what breaks."
    ),
    h.form
      .on("submit", () => ScoutMessage.SubmittedPublicScan())
      .attr("aria-busy", model.scanBusy ? "true" : "false")
      .class("mx-auto mt-8 flex max-w-xl flex-col gap-2 rounded-full border border-[var(--border)] bg-[var(--surface)] p-2 sm:flex-row sm:items-center")
      .children(
        h.input
          .attr("type", "text")
          .attr("placeholder", "https://your-site.com")
          .attr("aria-label", "Public website URL for quick cold-load scan")
          .attr("data-testid", "public-scan-input")
          .prop("value", model.scanInput)
          .prop("readOnly", model.scanBusy)
          .on("input", (p) => ScoutMessage.ChangedScanInput({ value: p.value }))
          .class("min-w-0 flex-1 bg-transparent px-4 py-2 text-sm text-[var(--ink)] outline-none placeholder:text-[var(--ink-muted)] read-only:opacity-60"),
        h.button
          .attr("type", "submit")
          .attr("data-testid", "public-scan-submit")
          .prop("disabled", model.scanBusy)
          .class(
            "cursor-pointer whitespace-nowrap rounded-full bg-[var(--btn-bg)] px-5 py-2.5 text-sm font-medium text-[var(--btn-ink)] transition hover:opacity-85 disabled:cursor-wait disabled:opacity-60"
          )
          .children(model.scanBusy ? "Scanning..." : "Scan a URL")
      ),
    model.scanBusy
      ? h.div
          .attr("role", "status")
          .attr("aria-live", "polite")
          .attr("data-testid", "public-scan-status")
          .class("mx-auto mt-3 inline-flex items-center gap-2 text-xs text-[var(--ink-muted)]")
          .children(
            h.span.class("inline-block h-2 w-2 animate-pulse rounded-full bg-[var(--outlier)]").children(),
            h.span.children("Opening headless browser · checking coverage, overflow, a11y, and headers (5–15s)...")
          )
      : model.scanError
        ? h.div
            .attr("role", "alert")
            .attr("data-testid", "public-scan-error")
            .class("mx-auto mt-3 inline-flex flex-wrap items-center justify-center gap-3 text-sm text-[var(--outlier-text)]")
            .children(
              h.span.children(model.scanError),
              h.button
                .attr("type", "button")
                .attr("data-testid", "public-scan-retry")
                .on("click", ScoutMessage.SubmittedPublicScan())
                .class("cursor-pointer rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs font-medium text-[var(--ink)] transition hover:bg-[var(--surface-hover)]")
                .children("Retry")
            )
        : h.span.class("hidden").children()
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
    model.activeControl === ctrl ? " ring-2 ring-[var(--outlier)] ring-offset-2 ring-offset-[var(--surface)]" : ""

  return h.section
    .attr("id", "demo")
    .class("w-full overflow-hidden rounded-[24px] border border-[var(--border)] bg-[var(--surface)]")
    .children(
      h.div.class("flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--surface-code)] px-5 py-3 text-[var(--ink-code)]").children(
        h.div.class("flex min-w-0 items-center gap-2.5 font-mono text-xs").children(
          h.span.class("rounded bg-[var(--outlier)] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-white").children("Scout"),
          h.span.class("truncate text-[#d6d3d1]").children("interactive state-machine sweep"),
          h.span
            .class(
              `rounded-full px-2 py-0.5 text-[10px] font-medium ${
                activeBugs === 0 ? "bg-[#166534]/40 text-[#86efac]" : "bg-[var(--outlier)]/25 text-[#fdba74]"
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
              "cursor-pointer rounded-lg bg-[var(--outlier)] px-4 py-1.5 font-mono text-xs font-medium text-white  transition hover:bg-[#9a3412]"
            )
            .children(model.isRunningSweep ? "Running Scout..." : "▶ Run Scout")
        )
      ),
      model.liveBanner
        ? h.div
            .attr("data-testid", "live-banner")
            .class("flex items-center gap-2 border-b border-[var(--outlier)]/35 bg-[var(--outlier-soft)] px-5 py-2 font-mono text-[11px] text-[var(--outlier-text)]")
            .children(
              h.span.class("inline-block h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-[var(--outlier)]").children(),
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
                    ? "border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)]"
                    : t && t.findingsCount > 0
                      ? "border-[var(--outlier)]/40 bg-[var(--outlier-soft)] text-[var(--outlier-text)]"
                      : t
                        ? "border-[var(--border)] bg-[var(--surface-2)] text-[var(--ink)]"
                        : "border-[var(--btn-bg)] bg-[var(--btn-bg)] text-[var(--btn-ink)]"
                }`
              )
              .children(`${active ? "●" : "○"} ${layerId}${badge}`)
          })
        ),
        !hasRun
          ? h.div.class("font-mono text-[11px] text-[var(--ink-muted)]").children(
              `Try Acme Cloud above or hit ▶ Run Scout to run all ${model.sweepEnabledLayers.length} enabled layers against this target.`
            )
          : model.sweepFindings.length === 0
            ? h.div
                .attr("data-testid", "sweep-pass")
                .class("flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-4 py-4 font-mono text-xs text-[var(--ink)]")
                .children(
                  h.span.children(
                    `PASS — 0 findings across ${model.sweepTimings.length} layers (${model.sweepDurationMs}ms).`
                  ),
                  h.span.class("text-[11px] text-[var(--ink)]").children(
                    `${model.sweepStatesExplored} live states · ${model.sweepWasmStates} TLA+ states`
                  )
                )
            : h.div.class("space-y-2.5").children(
                h.div.class("flex items-center justify-between font-mono text-[11px] text-[var(--ink-muted)]").children(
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
                        isCrit ? "border-[#fca5a5] bg-[var(--outlier-soft)]/70" : "border-[var(--border)] bg-[var(--bg)]/70"
                      }`
                    )
                    .children(
                      h.div.class("flex flex-wrap items-start justify-between gap-3 sm:flex-nowrap").children(
                        h.div.class("min-w-0 space-y-1").children(
                          h.div.class("flex flex-wrap items-center gap-1.5").children(
                            h.span
                              .class(
                                `rounded px-1.5 py-0.5 text-[10px] font-medium uppercase ${
                                  isCrit
                                    ? "bg-[#b91c1c] text-white"
                                    : f.kind === "bug"
                                      ? "bg-[var(--outlier)] text-[var(--outlier-ink)]"
                                      : "bg-[var(--outlier-soft)] text-[var(--outlier-text)]"
                                }`
                              )
                              .children(`${f.severity}/${f.kind}`),
                            h.span.class("font-medium text-[var(--outlier-text)]").children(f.layer),
                            h.span.class("text-[10px] text-[var(--ink-muted)]").children(`score=${f.impactScore}`)
                          ),
                          h.div.class("font-medium text-[var(--ink)]").children(f.title),
                          h.div.class("break-words text-[10.5px] text-[var(--ink-muted)]").children(`where: ${f.attribution}`),
                          h.div.class("break-words text-[10.5px] text-[var(--ink-muted)]").children(`why: ${f.detail}`),
                          h.div.class("text-[10px] text-[var(--ink-muted)]").children(`check: scout verify ${f.id}`)
                        ),
                        f.fixBug
                          ? h.button
                              .attr("type", "button")
                              .attr("data-testid", `fix-sweep-${f.fixBug}`)
                              .on("click", ScoutMessage.ClickedFixSweepFinding({ bug: f.fixBug }))
                              .class(
                                "shrink-0 cursor-pointer rounded-full bg-[var(--btn-bg)] px-3.5 py-1.5 text-[11px] font-medium text-[var(--btn-ink)] transition hover:opacity-85"
                              )
                              .children("Fix & verify")
                          : h.span.class("hidden").children()
                      )
                    )
                })
              )
      ),
      h.div.class("border-t border-[var(--border)] bg-[var(--surface-2)] px-5 py-3").children(
        h.div.class("flex flex-wrap items-center justify-between gap-3 font-mono text-[11px]").children(
          h.div.class("flex flex-wrap items-center gap-4").children(
            h.button
              .attr("type", "button")
              .attr("data-testid", "toggle-bug-drawer")
              .on("click", ScoutMessage.ToggledDisclosure({ panel: "bugs" }))
              .class("cursor-pointer py-1.5 text-[var(--ink-muted)] transition hover:text-[var(--ink)]")
              .children(model.showBugDrawer ? `Planted bugs (${activeBugs}/7) ▴` : `Planted bugs (${activeBugs}/7) ▾`),
            h.button
              .attr("type", "button")
              .attr("data-testid", "toggle-wire-drawer")
              .on("click", ScoutMessage.ToggledDisclosure({ panel: "wire" }))
              .class("cursor-pointer py-1.5 text-[var(--ink-muted)] transition hover:text-[var(--ink)]")
              .children(
                model.showWireDrawer
                  ? `WebMCP wire (${model.wireCallCount}) ▴`
                  : `WebMCP wire (${model.wireCallCount}) ▾`
              )
          ),
          h.span.class("text-[10.5px] text-[var(--ink-muted)]").children("CLI adds native Spock + Semguard")
        ),
        model.showBugDrawer
          ? h.div.class("mt-3 flex flex-wrap gap-1.5 border-t border-[var(--border)] pt-3").children(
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
                        ? "border-[var(--outlier)]/35 bg-[var(--outlier-soft)] text-[var(--outlier-text)]"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)]"
                    }`
                  )
                  .children(`${on ? "●" : "○"} ${label}`)
              )
            )
          : h.span.class("hidden").children(),
        model.showWireDrawer
          ? h.div.class("mt-3 border-t border-[var(--border)] pt-3").children(
              model.wireLogs.length === 0
                ? h.div.class("font-mono text-[11px] text-[var(--ink-muted)]").children("Hit ▶ Run Scout to stream live WebMCP tool calls.")
                : h.div
                    .class("max-h-[160px] space-y-1 overflow-auto rounded-xl bg-[var(--surface-code)] p-3 font-mono text-[10.5px] leading-5")
                    .children(
                      ...model.wireLogs.slice(0, 12).map((row) =>
                        h.div.key(String(row.id)).class("flex flex-wrap items-center gap-2 text-[var(--ink-code)]").children(
                          h.span.class("text-[#fdba74]").children(row.tool),
                          h.span.class("truncate text-[#a8a29e]").children(row.inputSummary),
                          h.span.class("text-[#86efac]").children(`→ ${row.outputSummary}`),
                          row.redacted
                            ? h.span.class("rounded bg-[#dc2626]/25 px-1.5 text-[9.5px] text-[#fca5a5]").children("[REDACTED]")
                            : h.span.class("hidden").children(),
                          h.span.class("ml-auto text-[var(--ink-muted)]").children(`${row.durationMs}ms`)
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
    .class("w-full overflow-hidden rounded-[24px] border border-[var(--border)] bg-[var(--surface)]")
    .children(
      h.div.class("border-b border-[var(--border)] bg-[var(--surface-2)] px-5 py-3.5").children(
        h.div.class("flex flex-wrap items-center justify-between gap-3").children(
          h.h2.class("text-sm font-medium text-[var(--ink)]").children("Connect an agent"),
          h.div.class("inline-flex flex-wrap rounded-full border border-[var(--border)] bg-[var(--bg)] p-1 text-[12px]").children(
            ...tabs.map((t) =>
              h.button
                .key(t.id)
                .attr("type", "button")
                .attr("data-testid", `connect-${t.id}`)
                .on("click", ScoutMessage.SelectedConnectTab({ tab: t.id }))
                .class(
                  `cursor-pointer rounded-full px-3 py-1 transition ${
                    model.connectTab === t.id
                      ? "bg-[var(--btn-bg)] font-medium text-[var(--btn-ink)]"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  }`
                )
                .children(t.label)
            )
          )
        ),
        h.p.class("mt-1.5 text-[13px] text-[var(--ink-muted)]").children(current.subtitle)
      ),
      h.div.class("bg-[var(--surface-code)]").children(
        h.div.class("flex items-center justify-between border-b border-white/10 px-4 py-2 text-[12px]").children(
          h.span.class("text-[#a3a3a3]").children(
            current.id === "mcp" ? "mcp.json" : current.id === "cli" ? "shell" : current.id === "skill" ? "agent skill" : "auth"
          ),
          h.button
            .attr("type", "button")
            .attr("data-testid", "copy-connect")
            .on("click", ScoutMessage.ClickedCopy({ key: `connect-${current.id}`, text: current.code }))
            .class(
              "cursor-pointer rounded-full bg-white/15 px-3 py-1 text-[#fbfef9] transition hover:bg-white/25"
            )
            .children(model.copiedKey === `connect-${current.id}` ? "Copied" : "Copy")
        ),
        h.pre
          .class("min-h-[156px] overflow-x-auto px-4 py-3.5 text-xs leading-6 text-[var(--ink-code)]")
          .children(...(current.lang === "json" ? renderTokens(h, tokenizeJson(current.code)) : [current.code]))
      ),
      h.div.class("grid gap-3 border-t border-[var(--border)] bg-[var(--surface-2)] px-5 py-3.5 text-[12px] sm:grid-cols-4").children(
        h.div.children(
          h.div.class("text-[10px] uppercase tracking-wider text-[var(--ink-muted)]").children("Output"),
          h.div.class("mt-0.5 text-[var(--ink)]").children("--agent · --json")
        ),
        h.div.children(
          h.div.class("text-[10px] uppercase tracking-wider text-[var(--ink-muted)]").children("Exit codes"),
          h.div.class("mt-0.5 text-[var(--ink)]").children("0 ok · 1 bug · 2 auth")
        ),
        h.div.children(
          h.div.class("text-[10px] uppercase tracking-wider text-[var(--ink-muted)]").children("Receipts"),
          h.div.class("mt-0.5 text-[var(--ink)]").children(".scout/findings/*.json")
        ),
        h.div.children(
          h.div.class("text-[10px] uppercase tracking-wider text-[var(--ink-muted)]").children("Layers"),
          h.div.class("mt-0.5 text-[var(--ink)]").children(`${BUILTIN_LAYER_COUNT} built-in + custom`)
        )
      )
    )
}

const renderWorkflow = (h: H) => {
  const steps = [
    {
      num: "01",
      title: "Zero-install CLI",
      body: "Run npx github:acoyfellow/scout sweep <url> --inject --agent against any URL or PR preview."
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

  return h.section.class("grid gap-8 border-t border-[var(--border)] py-10 md:grid-cols-3").children(
    ...steps.map((s) =>
      h.div.key(s.num).class("space-y-1.5").children(
        h.div.class("font-mono text-xs text-[var(--outlier-text)]").children(s.num),
        h.h3.class("text-sm font-medium text-[var(--ink)]").children(s.title),
        h.p.class("text-sm leading-relaxed text-[var(--ink-muted)]").children(s.body)
      )
    )
  )
}

const renderFooterDrawer = (h: H, model: ScoutModelType) =>
  h.footer.class("border-t border-[var(--border)] pt-5").children(
    h.div.class("flex flex-wrap items-center justify-between gap-3 font-mono text-xs").children(
      h.button
        .attr("type", "button")
        .on("click", ScoutMessage.ToggledDisclosure({ panel: "sdk" }))
        .class("cursor-pointer py-1.5 text-[var(--ink-muted)] transition hover:text-[var(--ink)]")
        .children(model.showSdkDrawer ? "CLI commands ▴" : "CLI commands ▾"),
      model.showSdkDrawer
        ? h.button
            .attr("type", "button")
            .on("click", ScoutMessage.ClickedCopy({ key: "sdk", text: DROP_IN_SNIPPET }))
            .class("cursor-pointer py-1.5 text-[var(--ink-muted)] transition hover:text-[var(--ink)]")
            .children(model.copiedKey === "sdk" ? "Copied" : "Copy")
        : h.button
            .attr("type", "button")
            .on("click", ScoutMessage.SwitchedPageView({ view: "docs" }))
            .class("cursor-pointer py-1.5 text-[var(--outlier-text)] transition hover:underline")
            .children("Read the docs →")
    ),
    model.showSdkDrawer
      ? h.pre
          .class("mt-3 overflow-x-auto rounded-xl bg-[var(--surface-code)] p-4 text-xs leading-6 text-[var(--ink-code)]")
          .children(DROP_IN_SNIPPET)
      : h.span.class("hidden").children()
  )

const renderDocsCodeBlock = (h: H, block: DocsCodeBlock, copiedKey: string | null) =>
  h.div.key(block.id).class("overflow-hidden rounded-xl border border-[#2a2623] bg-[var(--surface-code)]").children(
    h.div.class("flex items-center justify-between border-b border-[#2a2623] px-3.5 py-2 font-mono text-[11px]").children(
      h.span.class("text-[#a8a29e]").children(block.label),
      h.button
        .attr("type", "button")
        .on("click", ScoutMessage.ClickedCopy({ key: block.id, text: block.code }))
        .class("inline-flex min-h-[28px] cursor-pointer items-center px-1.5 text-[#a8a29e] transition hover:text-white")
        .children(copiedKey === block.id ? "Copied" : "Copy")
    ),
    h.pre
      .class("overflow-x-auto p-3.5 text-[12px] leading-6 text-[var(--ink-code)]")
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
    ? "bg-[var(--outlier)] text-[var(--outlier-ink)]"
    : "bg-[var(--glass)] text-[var(--ink)]"

const renderDocsPage = (h: H, model: ScoutModelType) => {
  const docsMod = getLoadedDocs()
  if (!docsMod) {
    return h.div.class("py-12 text-center font-mono text-xs text-[var(--ink-muted)]").children("Loading documentation...")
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
        h.div.class("px-3 pb-1 font-mono text-[10.5px] uppercase tracking-wider text-[var(--ink-muted)]").children("Documentation"),
        ...docsMod.DOCS_QUADRANTS.map((q) =>
          h.button
            .key(q.id)
            .attr("type", "button")
            .attr("data-testid", `docs-tab-${q.id}`)
            .on("click", ScoutMessage.SelectedDocsQuadrant({ quadrant: q.id }))
            .class(
              `block w-full cursor-pointer rounded-xl px-3 py-2 text-left transition ${
                model.docsQuadrant === q.id
                  ? "bg-[var(--surface)] font-medium text-[var(--ink)] ring-1 ring-[var(--border)]"
                  : "text-[var(--ink-muted)] hover:bg-[var(--surface)] hover:text-[var(--ink)]"
              }`
            )
            .children(
              h.div.class("text-sm").children(q.label),
              h.div.class("mt-0.5 font-mono text-[10.5px] text-[var(--ink-muted)]").children(q.subtitle)
            )
        )
      ),
      h.div.class("hidden rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 lg:block").children(
        h.div.class("pb-2 font-mono text-[10px] uppercase tracking-wider text-[var(--ink-muted)]").children("On this page"),
        h.ul.class("max-h-[46vh] space-y-1 overflow-y-auto pr-1").children(
          ...visibleArticles.map((article) => {
            const meta = layerMetaMap.get(article.id)
            return h.li.key(article.id).children(
              h.a
                .attr("href", `#${article.id}`)
                .class("block truncate rounded-md px-2 py-1 font-mono text-[11px] text-[var(--ink-muted)] transition hover:bg-[var(--surface-2)] hover:text-[var(--ink)]")
                .children(meta ? meta.layerId : article.title)
            )
          })
        )
      ),
      h.div.class("pt-1").children(
        h.button
          .attr("type", "button")
          .on("click", ScoutMessage.SwitchedPageView({ view: "arena" }))
          .class("cursor-pointer px-3 py-1.5 font-mono text-xs text-[var(--outlier-text)] transition hover:text-[var(--outlier-text)]")
          .children("← Back to demo")
      )
    ),
    h.div.class("min-w-0 space-y-5").children(
      h.div.class("border-b border-[var(--border)] pb-5").children(
        h.div.class("font-mono text-[11px] uppercase tracking-wider text-[var(--outlier-text)]").children(
          `${active.label} · ${active.subtitle}`
        ),
        h.p.class("mt-2 max-w-2xl text-sm leading-6 text-[var(--ink-muted)]").children(active.summary),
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
                        ? "bg-[var(--btn-bg)] font-medium text-[var(--btn-ink)]"
                        : "bg-[var(--surface)] text-[var(--ink-muted)] ring-1 ring-[var(--border)] hover:text-[var(--ink)]"
                    }`
                  )
                  .children(`${tab.label} (${planeCounts[tab.id] ?? 0})`)
              )
            )
          : h.span.class("hidden").children()
      ),
      isLayers
        ? h.div.class("overflow-x-auto rounded-[24px] border border-[var(--border)] bg-[var(--surface)]").children(
            h.table.class("w-full border-collapse text-left text-xs").children(
              h.thead.class("bg-[var(--bg)] font-mono text-[10.5px] uppercase tracking-wider text-[var(--ink-muted)]").children(
                h.tr.children(
                  h.th.class("border-b border-[var(--border)] px-3.5 py-2.5 font-medium").children("Layer"),
                  h.th.class("border-b border-[var(--border)] px-3.5 py-2.5 font-medium").children("Plane"),
                  h.th.class("border-b border-[var(--border)] px-3.5 py-2.5 font-medium").children("Packs"),
                  h.th.class("border-b border-[var(--border)] px-3.5 py-2.5 font-medium").children("What it catches")
                )
              ),
              h.tbody.class("divide-y divide-[var(--border)]").children(
                ...visibleArticles.map((article) => {
                  const meta = layerMetaMap.get(article.id)
                  return h.tr.key(`idx-${article.id}`).class("transition hover:bg-[var(--bg)]/70").children(
                    h.td.class("whitespace-nowrap px-3.5 py-2 font-mono font-medium").children(
                      h.a
                        .attr("href", `#${article.id}`)
                        .class("text-[var(--ink)] underline-offset-2 hover:text-[var(--outlier-text)] hover:underline")
                        .children(meta?.layerId ?? article.id)
                    ),
                    h.td.class("whitespace-nowrap px-3.5 py-2").children(
                      h.span
                        .class(`inline-flex rounded-md px-2 py-0.5 font-mono text-[10.5px] ${planeBadgeClass(meta?.plane ?? "runtime")}`)
                        .children(meta?.planeLabel ?? "Runtime")
                    ),
                    h.td.class("whitespace-nowrap px-3.5 py-2 font-mono text-[11px] text-[var(--ink-muted)]").children(
                      meta?.packs.join(", ") ?? ""
                    ),
                    h.td.class("px-3.5 py-2 text-[var(--ink)]").children(meta?.shortTitle ?? article.title)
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
          .class("scroll-mt-8 space-y-3.5 rounded-[24px] border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6")
          .children(
            h.div.children(
              meta
                ? h.div.class("flex flex-wrap items-center gap-2").children(
                    h.span
                      .class(`inline-flex rounded-md px-2 py-0.5 font-mono text-[10.5px] font-medium ${planeBadgeClass(meta.plane)}`)
                      .children(meta.planeLabel),
                    h.span.class("font-mono text-sm font-medium text-[var(--ink)]").children(meta.layerId),
                    ...meta.packs.map((pk) =>
                      h.span
                        .key(pk)
                        .class("rounded-md bg-[var(--bg)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--ink-muted)] ring-1 ring-[var(--border)]")
                        .children(pk)
                    )
                  )
                : h.span.class("hidden").children(),
              h.h2
                .class(`${meta ? "mt-2 text-base" : "text-lg"} font-medium tracking-tight text-[var(--ink)]`)
                .children(meta ? meta.shortTitle : article.title),
              h.p.class("mt-1 text-sm leading-6 text-[var(--ink-muted)]").children(article.lead)
            ),
            article.steps
              ? h.ol.class("space-y-1.5 text-sm leading-6 text-[var(--ink)]").children(
                  ...article.steps.map((step, i) =>
                    h.li.key(String(i)).class("rounded-lg bg-[var(--bg)] px-3.5 py-2").children(step)
                  )
                )
              : h.span.class("hidden").children(),
            article.table
              ? h.div.class("overflow-x-auto rounded-xl border border-[var(--border)]").children(
                  h.table.class("w-full border-collapse text-left text-xs").children(
                    h.thead.class("bg-[var(--bg)] font-mono text-[11px] text-[var(--ink-muted)]").children(
                      h.tr.children(
                        ...article.table.headers.map((head) =>
                          h.th.key(head).class("border-b border-[var(--border)] px-3.5 py-2.5 font-medium").children(head)
                        )
                      )
                    ),
                    h.tbody.class("divide-y divide-[var(--border)] text-[var(--ink)]").children(
                      ...article.table.rows.map((row, idx) =>
                        h.tr.key(String(idx)).children(
                          ...row.map((cell, cIdx) =>
                            h.td
                              .key(String(cIdx))
                              .class(`px-3.5 py-2.5 align-top ${cIdx === 0 ? "font-mono font-medium text-[var(--ink)]" : ""}`)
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
              ? h.div.class("rounded-xl border border-[var(--outlier)]/35 bg-[var(--outlier-soft)] px-4 py-3 text-xs leading-5 text-[var(--outlier-text)]").children(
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
                  "group flex flex-col items-start rounded-[24px] border border-[var(--border)] bg-[var(--surface)] px-5 py-4 transition hover:border-[var(--outlier)] hover:bg-[var(--outlier-soft)]"
                )
                .children(
                  h.span.class("font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-muted)]").children("← Previous"),
                  h.span.class("mt-1 text-sm font-medium text-[var(--ink)] group-hover:text-[var(--outlier-text)]").children(prevQuad.label),
                  h.span.class("mt-0.5 text-xs text-[var(--ink-muted)]").children(prevQuad.subtitle)
                )
            : h.div.class("hidden sm:block").children(),
          nextQuad
            ? h.a
                .attr("href", docsPathForQuadrant(nextQuad.id))
                .class(
                  "group flex flex-col items-end rounded-[24px] border border-[var(--border)] bg-[var(--surface)] px-5 py-4 text-right transition hover:border-[var(--outlier)] hover:bg-[var(--outlier-soft)]"
                )
                .children(
                  h.span.class("font-mono text-[11px] uppercase tracking-[0.12em] text-[var(--ink-muted)]").children("Next →"),
                  h.span.class("mt-1 text-sm font-medium text-[var(--ink)] group-hover:text-[var(--outlier-text)]").children(nextQuad.label),
                  h.span.class("mt-0.5 text-xs text-[var(--ink-muted)]").children(nextQuad.subtitle)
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

    PublicScanReset: ($) => $.evolve({ scanBusy: false, scanError: null }),

    HistoryRouteSynced: ($, { view, quadrant }) => {
      const next = $.evolve({ pageView: view, docsQuadrant: quadrant, scanBusy: false, scanError: null })
      syncLatestModel(next.model)
      return view === "docs" && !getLoadedDocs() ? next.run(LoadDocsCmd.make({})) : next
    },

    ToggledTheme: ($) => {
      const nextTheme = $.model.colorTheme === "dark" ? "light" : "dark"
      if (typeof window !== "undefined") {
        document.documentElement.setAttribute("data-theme", nextTheme)
        try {
          localStorage.setItem("scout-theme", nextTheme)
        } catch {}
      }
      const next = $.evolve({ colorTheme: nextTheme })
      syncLatestModel(next.model)
      return next
    },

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
    h.div.class("min-h-screen bg-[var(--bg)] text-[var(--ink)]").children(
      h.div.class("mx-auto max-w-5xl px-5 py-8 sm:px-8 sm:py-10").children(
        h.header.class("sticky top-5 z-30 w-full").children(
          h.div.class("flex w-full flex-wrap items-center justify-between gap-4 rounded-full border border-[var(--border)] bg-[var(--nav-bg)] px-5 py-2.5 backdrop-blur-md").children(
            h.button
              .attr("type", "button")
              .on("click", ScoutMessage.SwitchedPageView({ view: "arena" }))
              .class("flex cursor-pointer items-center gap-2.5 text-left")
              .children(
                h.img
                  .attr("src", "/brand/scout-mark-animated.svg")
                  .attr("alt", "scout")
                  .attr("width", "26")
                  .attr("height", "26"),
                h.span.class("text-[15px] font-medium tracking-[-0.02em] text-[var(--ink)]").children("scout")
              ),
            h.nav.attr("aria-label", "Primary").class("flex flex-wrap items-center gap-4 text-[14px]").children(
              model.pageView === "docs"
                ? h.button
                    .attr("type", "button")
                    .attr("data-testid", "nav-arena")
                    .on("click", ScoutMessage.SwitchedPageView({ view: "arena" }))
                    .class("inline-flex min-h-[28px] cursor-pointer items-center py-1 text-[var(--ink-muted)] transition hover:text-[var(--ink)]")
                    .children("Overview")
                : h.span.class("hidden").children(),
              h.button
                .attr("type", "button")
                .attr("data-testid", "nav-docs")
                .on("click", ScoutMessage.SwitchedPageView({ view: "docs" }))
                .class(
                  `inline-flex min-h-[28px] cursor-pointer items-center py-1 transition ${
                    model.pageView === "docs"
                      ? "font-medium text-[var(--ink)]"
                      : "text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  }`
                )
                .children("Docs"),
              h.a
                .attr("href", "/SKILL.md")
                .class("inline-flex min-h-[28px] items-center py-1 text-[var(--ink-muted)] transition hover:text-[var(--ink)]")
                .children("SKILL.md"),
              h.a
                .attr("href", "https://github.com/acoyfellow/scout")
                .attr("target", "_blank")
                .attr("rel", "noreferrer")
                .attr("aria-label", "GitHub")
                .attr("title", "GitHub")
                .class("inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--glass)] hover:text-[var(--ink)]")
                .children(renderGithubIcon(h)),
              h.button
                .attr("type", "button")
                .attr("aria-label", "Toggle color theme")
                .attr("title", "Toggle color theme")
                .attr("data-testid", "theme-toggle")
                .on("click", ScoutMessage.ToggledTheme())
                .class("inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--ink-muted)] transition hover:bg-[var(--glass)] hover:text-[var(--ink)]")
                .children(renderThemeIcon(h, model.colorTheme))
            )
          )
        ),
        model.pageView === "docs"
          ? h.main.class("pt-10").children(renderDocsPage(h, model))
          : h.main.class("space-y-8 pb-12").children(
              renderHero(h, model),
              renderUnifiedDemoWidget(h, model),
              renderConnectAgentCard(h, model),
              h.div.class("w-full").children(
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
