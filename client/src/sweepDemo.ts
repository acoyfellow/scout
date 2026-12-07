import { Command } from "@effect/ui"
import { Effect } from "effect"
import {
  dispatchBridgeMessage,
  ensureScoutMounted,
  getLatestModel,
  ScoutMessage,
  type BugKey,
  type FilterTag
} from "./runtime"

const waitMs = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const burnMainThread = (targetMs: number): number => {
  const t0 = performance.now()
  let acc = 0
  while (performance.now() - t0 < targetMs) {
    for (let i = 0; i < 4000; i++) acc += Math.imul(i ^ 31, 2654435761)
  }
  return acc === -1 ? 0 : Math.round(performance.now() - t0)
}

let stormRafId: number | null = null
let stormTick = 0
let sweepWasmReady = false

export const syncIdleStormLoop = (enabled: boolean): void => {
  if (typeof window === "undefined") return
  if (!enabled) {
    if (stormRafId !== null) {
      cancelAnimationFrame(stormRafId)
      stormRafId = null
    }
    return
  }
  if (stormRafId !== null) return
  const step = () => {
    const el = document.getElementById("preview-pulse")
    if (el) {
      for (let i = 0; i < 6; i++) {
        el.setAttribute("data-tick", String(stormTick++))
      }
    }
    stormRafId = requestAnimationFrame(step)
  }
  stormRafId = requestAnimationFrame(step)
}

const makeShortId = (layer: string, key: string): string => {
  let h = 2166136261
  const raw = `${layer}:${key}`
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return `f_${(h >>> 0).toString(16).padStart(8, "0")}`
}

const measureTrueIdleMutations = (windowMs: number): Promise<{ count: number; ratePerSec: number; culprit: string }> =>
  new Promise((resolve) => {
    const root = document.getElementById("preview-pane") ?? document.documentElement
    let count = 0
    const byTarget = new Map<string, number>()
    const describe = (node: Node) => {
      const el = node.nodeType === 1 ? (node as Element) : node.parentElement
      if (!el) return "document"
      const tag = el.tagName.toLowerCase()
      const id = el.id ? `#${el.id}` : ""
      return `${tag}${id}`
    }
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        count++
        const kind = r.type === "attributes" ? `attr:${r.attributeName ?? "?"}` : r.type
        const key = `${kind} on ${describe(r.target)}`
        byTarget.set(key, (byTarget.get(key) ?? 0) + 1)
      }
    })
    mo.observe(root, { subtree: true, childList: true, attributes: true, characterData: true })
    const t0 = performance.now()
    setTimeout(() => {
      mo.disconnect()
      const elapsed = Math.max(100, Math.round(performance.now() - t0))
      const top = Array.from(byTarget.entries()).sort((a, b) => b[1] - a[1])[0]
      resolve({
        count,
        ratePerSec: Math.round((count * 1000) / elapsed),
        culprit: top ? `${top[1]}x ${top[0]}` : "none"
      })
    }, windowMs)
  })

const bugForInvariantId = (id: string): BugKey | null => {
  if (id === "checkout_total_matches_payload") return "silentPayload"
  if (id === "filter_matches_rendered_items") return "staleRace"
  if (id === "zero_failed_fetches") return "swallowed500"
  if (id === "idempotent_order_submit") return "doubleSubmit"
  return null
}

export class RunSweepCmd extends Command.Service<RunSweepCmd>()("scout/RunSweep", {
  success: ScoutMessage
}) {
  static readonly layer = this.toLayer(() =>
    Effect.promise(async () => {
      const sweepStart = performance.now()
      const handle = ensureScoutMounted()
      const model = getLatestModel()
      const enabled = new Set(model.sweepEnabledLayers)
      const timings: Array<{ id: string; durationMs: number; findingsCount: number }> = []
      const findings: Array<{
        id: string
        layer: string
        kind: "bug" | "perf"
        severity: string
        impactScore: number
        title: string
        attribution: string
        detail: string
        fixBug: BugKey | null
      }> = []
      let statesExplored = 0
      let stepsExecuted = 0
      let wasmStates = 0

      if (enabled.has("mem:idle")) {
        dispatchBridgeMessage(
          ScoutMessage.LiveActivity({ control: "pulse", banner: "mem:idle — sampling 350ms true-idle DOM mutations..." })
        )
        const t0 = performance.now()
        const foundBefore = findings.length
        syncIdleStormLoop(model.bugIdleDomStorm)
        const mut = await measureTrueIdleMutations(350)
        syncIdleStormLoop(false)
        if (mut.ratePerSec >= 120) {
          findings.push({
            id: makeShortId("mem:idle", mut.culprit),
            layer: "mem:idle",
            kind: "perf",
            severity: mut.ratePerSec >= 300 ? "high" : "medium",
            impactScore: 112,
            title: `Idle DOM mutation storm: ${mut.ratePerSec} mutations/sec with no user input`,
            attribution: mut.culprit,
            detail: `Observed ${mut.count} mutations in a 350ms untouched idle window. Culprit: ${mut.culprit}.`,
            fixBug: "idleDomStorm"
          })
        }
        timings.push({
          id: "mem:idle",
          durationMs: Math.round(performance.now() - t0),
          findingsCount: findings.length - foundBefore
        })
      }

      if (enabled.has("spec:everystate")) {
        dispatchBridgeMessage(
          ScoutMessage.LiveActivity({ control: "coupon", banner: "spec:everystate — checking WASM Checkout.tla model & live trace..." })
        )
        const t0 = performance.now()
        const foundBefore = findings.length
        const es = await import("../../packages/scout/src/everystate")
        if (!sweepWasmReady) {
          const res = await fetch("/everystate.wasm")
          if (res.ok) {
            await es.initEverystateWasm(res)
            sweepWasmReady = true
          }
        }
        if (sweepWasmReady) {
          const conf = await es.runConformanceHunt(handle.callTool, es.CHECKOUT_TLA_SPEC, es.CHECKOUT_CONFORMANCE_PLAN)
          wasmStates = conf.modelCheck.distinct
          if (conf.status !== "conforms") {
            const stepLabel = conf.shrunkSteps.map((s) => s.label).join(" -> ") || "apply_coupon(SAVE50)"
            const firstDiff = conf.nearest[0]?.differs
              .map((d) => `${d.var}: live=${JSON.stringify(d.observed)} vs spec=${JSON.stringify(d.expected)}`)
              .join("; ")
            findings.push({
              id: makeShortId("spec:everystate", stepLabel),
              layer: "spec:everystate",
              kind: "bug",
              severity: "critical",
              impactScore: 130,
              title: `WASM TLA+ trace diverged from Checkout.tla at step ${conf.failingLine ?? 2} (${stepLabel})`,
              attribution: `Checkout.tla (${wasmStates} states verified in WASM) -> ${stepLabel}`,
              detail: firstDiff || conf.message || "Live trace diverged from Checkout.tla",
              fixBug: "silentPayload"
            })
          }
        }
        timings.push({
          id: "spec:everystate",
          durationMs: Math.round(performance.now() - t0),
          findingsCount: findings.length - foundBefore
        })
      }

      if (enabled.has("core:invariants")) {
        dispatchBridgeMessage(
          ScoutMessage.LiveActivity({ control: "submit", banner: "core:invariants — fuzzing state machine, races & fault injection..." })
        )
        const t0 = performance.now()
        const foundBefore = findings.length
        const hunter = await import("../../packages/scout/src/hunter")
        const hunt = await hunter.runCoverageHunt(handle.callTool, {
          steps: hunter.defaultHuntPlan(),
          onProgress: (p) => {
            const last = p.edges[p.edges.length - 1]
            const ctrl = last
              ? last.isFault
                ? "filter"
                : last.label.startsWith("apply_coupon")
                  ? "coupon"
                  : last.label.startsWith("set_billing")
                    ? "billing"
                    : last.label.startsWith("submit_checkout")
                      ? "submit"
                      : last.label.includes("filter")
                        ? "filter"
                        : null
              : null
            dispatchBridgeMessage(
              ScoutMessage.LiveActivity({
                control: ctrl,
                banner: last ? `core:invariants — ${last.label}` : "core:invariants — fuzzing checkout..."
              })
            )
          }
        })
        statesExplored = hunt.uniqueStates
        stepsExecuted = hunt.stepsExecuted
        for (const f of hunt.findings) {
          const fixBug = bugForInvariantId(f.invariantId)
          if (fixBug === "silentPayload" && findings.some((x) => x.fixBug === "silentPayload")) continue
          if (fixBug === "swallowed500" && !getLatestModel().bugSwallowed500 && f.detail.includes("[fault:")) continue
          const repro = f.minimalSteps.map((s) => s.label).join(" -> ")
          findings.push({
            id: makeShortId("core:invariants", f.invariantId),
            layer: "core:invariants",
            kind: "bug",
            severity: f.severity,
            impactScore: f.severity === "critical" ? 124 : 98,
            title: f.title,
            attribution: `${f.invariantId} · ${repro}`,
            detail: f.detail,
            fixBug
          })
        }
        timings.push({
          id: "core:invariants",
          durationMs: Math.round(performance.now() - t0),
          findingsCount: findings.length - foundBefore
        })
      }

      if (enabled.has("perf:waterfall")) {
        dispatchBridgeMessage(
          ScoutMessage.LiveActivity({ control: "filter", banner: "perf:waterfall — measuring /api/catalog boot waterfall..." })
        )
        const t0 = performance.now()
        const foundBefore = findings.length
        const tags: readonly FilterTag[] = ["all", "pro", "security"]
        const latest = getLatestModel()
        if (latest.bugSerialWaterfall) {
          for (const t of tags) {
            await fetch(`/api/catalog?tag=${t}`).then((r) => r.text()).catch(() => "")
            await waitMs(44)
          }
          const wfMs = Math.round(performance.now() - t0)
          findings.push({
            id: makeShortId("perf:waterfall", "serial-catalog"),
            layer: "perf:waterfall",
            kind: "perf",
            severity: "high",
            impactScore: 108,
            title: `3-step serial boot waterfall (${wfMs}ms across /api/catalog)`,
            attribution: "CheckoutBoot.ts#loadCatalogs",
            detail: `Sequential for...await across 3 catalog fetches took ${wfMs}ms instead of ~15ms in parallel.`,
            fixBug: "serialWaterfall"
          })
        } else {
          await Promise.all(tags.map((t) => fetch(`/api/catalog?tag=${t}`).then((r) => r.text()).catch(() => "")))
        }
        timings.push({
          id: "perf:waterfall",
          durationMs: Math.round(performance.now() - t0),
          findingsCount: findings.length - foundBefore
        })
      }

      if (enabled.has("perf:inp")) {
        dispatchBridgeMessage(
          ScoutMessage.LiveActivity({ control: "filter", banner: "perf:inp — measuring click-to-paint latency..." })
        )
        const t0 = performance.now()
        const foundBefore = findings.length
        const latest = getLatestModel()
        if (latest.bugMainThreadStall) {
          burnMainThread(155)
        }
        await new Promise<void>((res) => requestAnimationFrame(() => requestAnimationFrame(() => res())))
        const inpMs = Math.round(performance.now() - t0)
        if (inpMs >= 120) {
          findings.push({
            id: makeShortId("perf:inp", "filter-paint"),
            layer: "perf:inp",
            kind: "perf",
            severity: inpMs >= 200 ? "high" : "medium",
            impactScore: 104,
            title: `Sluggish click-to-paint latency: ${inpMs}ms on "security" filter`,
            attribution: "CheckoutAddons.ts#sortAndHighlight",
            detail: `Real click-to-double-rAF paint took ${inpMs}ms (threshold 120ms).`,
            fixBug: "mainThreadStall"
          })
        }
        timings.push({
          id: "perf:inp",
          durationMs: Math.round(performance.now() - t0),
          findingsCount: findings.length - foundBefore
        })
      }

      if (enabled.has("ui:matrix")) {
        const t0 = performance.now()
        const foundBefore = findings.length
        const overflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
        if (overflowPx > 4) {
          findings.push({
            id: makeShortId("ui:matrix", "overflow"),
            layer: "ui:matrix",
            kind: "bug",
            severity: "high",
            impactScore: 90,
            title: `Horizontal overflow: +${overflowPx}px`,
            attribution: "documentElement",
            detail: `scrollWidth exceeds innerWidth by ${overflowPx}px.`,
            fixBug: null
          })
        }
        timings.push({
          id: "ui:matrix",
          durationMs: Math.max(1, Math.round(performance.now() - t0)),
          findingsCount: findings.length - foundBefore
        })
      }

      findings.sort((a, b) => b.impactScore - a.impactScore)
      dispatchBridgeMessage(ScoutMessage.LiveActivity({ control: null, banner: null }))

      return ScoutMessage.SweepFinished({
        durationMs: Math.round(performance.now() - sweepStart),
        timings,
        findings,
        statesExplored,
        stepsExecuted,
        wasmStates
      })
    })
  )
}
