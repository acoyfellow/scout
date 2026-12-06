import { Command } from "@effect/ui"
import { Effect, Schema } from "effect"
import type { HuntStep } from "../../packages/scout/src/hunter"
import type { ScoutHandle } from "../../packages/scout/src/index"
import {
  dispatchBridgeMessage,
  ensureScoutMounted,
  getFindingSteps,
  getLatestModel,
  ScoutMessage,
  type FilterTag
} from "./runtime"

export type LogicBugKey = "silentPayload" | "staleRace" | "swallowed500" | "doubleSubmit"

export type FixRecipe = {
  readonly bugKey: LogicBugKey
  readonly file: string
  readonly removed: string
  readonly added: string
}

export const FINDING_FIX_RECIPES: Record<string, FixRecipe> = {
  checkout_total_matches_payload: {
    bugKey: "silentPayload",
    file: "checkout/pricing.ts",
    removed: "payloadChargeCents: baseCents",
    added: "payloadChargeCents: discountedCents"
  },
  filter_matches_rendered_items: {
    bugKey: "staleRace",
    file: "checkout/catalog.ts",
    removed: "renderedTag = res.tag; items = res.items",
    added: "if (reqId === latestReqId) { renderedTag = res.tag; items = res.items }"
  },
  zero_failed_fetches: {
    bugKey: "swallowed500",
    file: "checkout/catalog.ts",
    removed: "if (!res.ok) return { items: [], error: null }",
    added: "if (!res.ok) return { items: [], error: `HTTP ${res.status}` }"
  },
  idempotent_order_submit: {
    bugKey: "doubleSubmit",
    file: "checkout/submit.ts",
    removed: "submittedOrderCount += 1",
    added: "if (!submitting && submittedOrderCount === 0) submittedOrderCount = 1"
  }
}

const waitMs = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const controlForStep = (step: HuntStep): string | null => {
  if (step.kind === "fault") return "fault"
  if (step.kind === "concurrent") {
    return step.calls.some((a) => a.name === "submit_checkout") ? "submit" : "filter:security"
  }
  if (step.name === "apply_coupon") return "coupon"
  if (step.name === "set_billing") return "billing"
  if (step.name === "submit_checkout") return "submit"
  if (step.name === "select_filter") {
    const tag = String(step.params?.tag ?? "all")
    return `filter:${tag}`
  }
  return null
}

const replayStepsLive = async (
  handle: ScoutHandle,
  steps: readonly HuntStep[],
  paceMs: number,
  prefix: string
): Promise<void> => {
  await handle.callTool("diag_fault", { clear: true })
  await handle.callTool("diag_action", { name: "__reset__" })
  await waitMs(Math.min(paceMs, 240))

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!
    const control = controlForStep(step)
    dispatchBridgeMessage(
      ScoutMessage.LiveActivity({
        control,
        banner: `${prefix} ${i + 1}/${steps.length}: ${step.label}`
      })
    )
    if (step.kind === "fault") {
      await handle.callTool("diag_fault", step.rule)
    } else if (step.kind === "action") {
      await handle.callTool("diag_action", { name: step.name, params: step.params ?? {} })
    } else if (step.kind === "concurrent") {
      await Promise.all(
        step.calls.map((a) => handle.callTool("diag_action", { name: a.name, params: a.params ?? {} }))
      )
    }
    await waitMs(paceMs)
  }
}

export class ReplayFindingCmd extends Command.Service<ReplayFindingCmd>()("scout/ReplayFinding", {
  args: { fingerprint: Schema.String },
  success: ScoutMessage
}) {
  static readonly layer = this.toLayer(({ fingerprint }) =>
    Effect.promise(async () => {
      const handle = ensureScoutMounted()
      const steps = getFindingSteps(fingerprint)
      if (steps.length > 0) {
        await replayStepsLive(handle, steps, 440, "Replaying repro")
      }
      const inv = (await handle.callTool("diag_invariants", {})) as {
        failingCount?: number
        failingIds?: string[]
      }
      const banner =
        (inv.failingCount ?? 0) > 0
          ? `Reproduced live: ${(inv.failingIds ?? []).join(", ")}`
          : "Repro passed — 0 invariant failures"
      return ScoutMessage.ReplayFinished({ banner })
    })
  )
}

export class FixAndVerifyCmd extends Command.Service<FixAndVerifyCmd>()("scout/FixAndVerify", {
  args: {
    fingerprint: Schema.String,
    invariantId: Schema.String
  },
  success: ScoutMessage
}) {
  static readonly layer = this.toLayer(({ fingerprint, invariantId }) =>
    Effect.promise(async () => {
      const handle = ensureScoutMounted()
      const steps = getFindingSteps(fingerprint)
      if (steps.length > 0) {
        await replayStepsLive(handle, steps, 280, "Verifying fix")
      } else {
        await handle.callTool("diag_fault", { clear: true })
        await handle.callTool("diag_action", { name: "__reset__" })
      }
      const inv = (await handle.callTool("diag_invariants", {})) as {
        checks?: ReadonlyArray<{ id: string; ok: boolean; detail: string }>
      }
      const target = inv.checks?.find((c) => c.id === invariantId)
      const passed = target ? target.ok : (inv.checks ?? []).every((c) => c.ok)
      return ScoutMessage.FixVerified({
        fingerprint,
        passed,
        detail: passed
          ? `Verified fixed: ${invariantId} passed after replaying shrunk repro.`
          : target?.detail ?? "Invariant still failing."
      })
    })
  )
}

const burnMainThread = (targetMs: number): number => {
  const t0 = performance.now()
  let acc = 0
  while (performance.now() - t0 < targetMs) {
    for (let i = 0; i < 4000; i++) acc += Math.imul(i ^ 31, 2654435761)
  }
  return acc === -1 ? 0 : Math.round(performance.now() - t0)
}

export class RunBenchCmd extends Command.Service<RunBenchCmd>()("scout/RunBench", {
  success: ScoutMessage
}) {
  static readonly layer = this.toLayer(() =>
    Effect.promise(async () => {
      const totalStart = performance.now()
      const model = getLatestModel()
      const tags: readonly FilterTag[] = ["all", "pro", "security"]
      const bars: Array<{
        label: string
        startMs: number
        durationMs: number
        kind: "serial" | "parallel" | "blocking"
      }> = []

      dispatchBridgeMessage(
        ScoutMessage.LiveActivity({
          control: "filter:all",
          banner: model.bugSerialWaterfall
            ? "Benchmarking 3-step serial boot waterfall..."
            : "Benchmarking parallel catalog bootstrap..."
        })
      )

      const baseStart = performance.now()
      await Promise.all(tags.map((t) => fetch(`/api/catalog?tag=${t}`).then((r) => r.text()).catch(() => "")))
      const baseWaterfallMs = Math.max(12, Math.round(performance.now() - baseStart))

      const wfStart = performance.now()
      if (model.bugSerialWaterfall) {
        for (const t of tags) {
          const s = Math.round(performance.now() - wfStart)
          await fetch(`/api/catalog?tag=${t}`).then((r) => r.text()).catch(() => "")
          await waitMs(48)
          const d = Math.max(18, Math.round(performance.now() - wfStart - s))
          bars.push({ label: `GET /api/catalog?tag=${t}`, startMs: s, durationMs: d, kind: "serial" })
        }
      } else {
        await Promise.all(
          tags.map(async (t) => {
            const s = Math.round(performance.now() - wfStart)
            await fetch(`/api/catalog?tag=${t}`).then((r) => r.text()).catch(() => "")
            const d = Math.max(12, Math.round(performance.now() - wfStart - s))
            bars.push({ label: `GET /api/catalog?tag=${t}`, startMs: s, durationMs: d, kind: "parallel" })
          })
        )
      }
      const waterfallMs = Math.max(12, Math.round(performance.now() - wfStart))

      dispatchBridgeMessage(
        ScoutMessage.LiveActivity({
          control: "filter:security",
          banner: model.bugMainThreadStall
            ? "Measuring main-thread LoAF during filter render..."
            : "Measuring unblocked filter paint..."
        })
      )

      const stallOffset = Math.round(performance.now() - wfStart)
      const actStart = performance.now()
      let blockingMs = 4
      if (model.bugMainThreadStall) {
        blockingMs = burnMainThread(145)
      }
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      const actionMs = Math.max(4, Math.round(performance.now() - actStart))
      if (model.bugMainThreadStall) {
        bars.push({
          label: "LoAF: CheckoutAddons.ts#sortAndHighlight",
          startMs: stallOffset,
          durationMs: blockingMs,
          kind: "blocking"
        })
      }

      const bottlenecks: Array<{
        id: string
        bugKey: "serialWaterfall" | "mainThreadStall"
        severity: string
        title: string
        attribution: string
        impactMs: number
      }> = []

      if (model.bugSerialWaterfall) {
        bottlenecks.push({
          id: "serial_waterfall",
          bugKey: "serialWaterfall",
          severity: "high",
          title: `3-step serial boot waterfall (${waterfallMs}ms vs ${baseWaterfallMs}ms on main)`,
          attribution: "CheckoutBoot.ts#loadCatalogs -> sequential for...await instead of Promise.all",
          impactMs: Math.max(1, waterfallMs - baseWaterfallMs)
        })
      }
      if (model.bugMainThreadStall) {
        bottlenecks.push({
          id: "long_animation_frame",
          bugKey: "mainThreadStall",
          severity: "high",
          title: `Long animation frame ${blockingMs}ms (blocking ${Math.max(0, blockingMs - 50)}ms)`,
          attribution: "CheckoutAddons.ts#sortAndHighlight -> synchronous unmemoized pass on tab click",
          impactMs: blockingMs
        })
      }
      bottlenecks.sort((a, b) => b.impactMs - a.impactMs)

      dispatchBridgeMessage(ScoutMessage.LiveActivity({ control: null, banner: null }))

      return ScoutMessage.BenchFinished({
        durationMs: Math.round(performance.now() - totalStart),
        waterfallMs,
        baseWaterfallMs,
        blockingMs,
        baseBlockingMs: 4,
        actionMs,
        baseActionMs: 16,
        bars,
        bottlenecks
      })
    })
  )
}
