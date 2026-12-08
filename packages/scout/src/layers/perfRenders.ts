import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

export const perfRendersLayer: ScoutLayer = {
  id: "perf:renders",
  kind: "perf",
  needs: ["dom", "keyboard"],
  beforeNavigate: async ({ page }) => {
    await page
      .addInitScript(() => {
        const w = window as unknown as {
          __SCOUT_RENDER_STATE__?: {
            reactCommits: number
            reactRenderedFibers: number
            reactWastedFibers: number
            startDomProbe: () => void
            stopDomProbe: () => { mutatedNodes: number; mutationBatches: number; topSubtree: string }
          }
          __REACT_DEVTOOLS_GLOBAL_HOOK__?: any
        }
        if (w.__SCOUT_RENDER_STATE__) return

        let mutObs: MutationObserver | null = null
        let mutatedNodes = 0
        let mutationBatches = 0
        const subtreeCounts = new Map<string, number>()

        const state = {
          reactCommits: 0,
          reactRenderedFibers: 0,
          reactWastedFibers: 0,
          startDomProbe: () => {
            mutatedNodes = 0
            mutationBatches = 0
            subtreeCounts.clear()
            if (mutObs) mutObs.disconnect()
            mutObs = new MutationObserver((records) => {
              mutationBatches += 1
              for (const rec of records) {
                const count = Math.max(1, rec.addedNodes.length + rec.removedNodes.length)
                mutatedNodes += count
                const el = rec.target instanceof Element ? rec.target : rec.target.parentElement
                const key = el
                  ? `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}`
                  : "document"
                subtreeCounts.set(key, (subtreeCounts.get(key) ?? 0) + count)
              }
            })
            if (document.body) {
              mutObs.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true })
            }
          },
          stopDomProbe: () => {
            if (mutObs) {
              mutObs.disconnect()
              mutObs = null
            }
            let topSubtree = "body"
            let maxCount = 0
            for (const [k, v] of subtreeCounts.entries()) {
              if (v > maxCount) {
                maxCount = v
                topSubtree = k
              }
            }
            return { mutatedNodes, mutationBatches, topSubtree }
          }
        }
        w.__SCOUT_RENDER_STATE__ = state

        const hook = w.__REACT_DEVTOOLS_GLOBAL_HOOK__ ?? {
          supportsFiber: true,
          inject: () => 1,
          onCommitFiberRoot: () => {},
          onCommitFiberUnmount: () => {}
        }
        const origCommit = typeof hook.onCommitFiberRoot === "function" ? hook.onCommitFiberRoot : null
        hook.onCommitFiberRoot = function (rendererID: unknown, root: any, ...rest: unknown[]) {
          try {
            state.reactCommits += 1
            const stack: any[] = root?.current ? [root.current] : []
            let visited = 0
            while (stack.length > 0 && visited < 2000) {
              const fiber = stack.pop()
              visited += 1
              if ((fiber.flags & 1) !== 0) {
                state.reactRenderedFibers += 1
                if (fiber.alternate && fiber.memoizedProps === fiber.alternate.memoizedProps && fiber.memoizedState === fiber.alternate.memoizedState) {
                  state.reactWastedFibers += 1
                }
              }
              if (fiber.child) stack.push(fiber.child)
              if (fiber.sibling) stack.push(fiber.sibling)
            }
          } catch {}
          if (origCommit) return origCommit.call(this, rendererID, root, ...rest)
        }
        w.__REACT_DEVTOOLS_GLOBAL_HOOK__ = hook
      })
      .catch(() => {})
  },
  run: async (ctx) => {
    const findings: ScoutFinding[] = []

    const target = (await ctx.page
      .evaluate(() => {
        const isSafe = (el: Element) => {
          const s = getComputedStyle(el)
          if (s.display === "none" || s.visibility === "hidden") return false
          if (el.closest("[inert], [aria-hidden='true']")) return false
          const r = el.getBoundingClientRect()
          if (r.width < 12 || r.height < 12 || r.top < 0 || r.bottom > window.innerHeight) return false
          const txt = (el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.textContent || "").trim()
          return !/delete|remove|logout|sign out|deploy|charge|submit|pay|order|rollback/i.test(txt)
        }
        const input = Array.from(
          document.querySelectorAll("input:not([disabled]):not([type='hidden']):not([type='submit']):not([type='checkbox']):not([type='radio'])")
        ).find(isSafe)
        if (input) {
          const r = input.getBoundingClientRect()
          const label = (input.getAttribute("aria-label") || input.getAttribute("placeholder") || input.id || "input").trim().slice(0, 32)
          return { kind: "type" as const, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), label }
        }
        return null
      })
      .catch(() => null)) as { kind: "type"; x: number; y: number; label: string } | null

    if (!target) return findings

    const pre = (await ctx.page
      .evaluate(() => {
        const st = (window as unknown as { __SCOUT_RENDER_STATE__?: any }).__SCOUT_RENDER_STATE__
        st?.startDomProbe()
        return {
          commits: Number(st?.reactCommits ?? 0),
          wasted: Number(st?.reactWastedFibers ?? 0)
        }
      })
      .catch(() => ({ commits: 0, wasted: 0 }))) as { commits: number; wasted: number }

    await ctx.page.mouse.click(target.x, target.y).catch(() => {})
    await ctx.page.keyboard.type("a", { delay: 0 }).catch(() => {})
    await ctx.page.waitForTimeout(80)
    await ctx.page.keyboard.press("Backspace").catch(() => {})
    await ctx.page.waitForTimeout(80)

    const post = (await ctx.page
      .evaluate(() => {
        const st = (window as unknown as { __SCOUT_RENDER_STATE__?: any }).__SCOUT_RENDER_STATE__
        const dom = st?.stopDomProbe?.() ?? { mutatedNodes: 0, mutationBatches: 0, topSubtree: "body" }
        return {
          dom,
          commits: Number(st?.reactCommits ?? 0),
          wasted: Number(st?.reactWastedFibers ?? 0)
        }
      })
      .catch(() => ({ dom: { mutatedNodes: 0, mutationBatches: 0, topSubtree: "body" }, commits: 0, wasted: 0 }))) as {
      dom: { mutatedNodes: number; mutationBatches: number; topSubtree: string }
      commits: number
      wasted: number
    }

    const wastedDelta = post.wasted - pre.wasted
    if (wastedDelta >= 30) {
      findings.push({
        id: makeFindingId("perf:renders", `wasted-fibers:${target.label}`),
        layer: "perf:renders",
        kind: "perf",
        severity: wastedDelta >= 80 ? "high" : "medium",
        confidence: 0.9,
        impactScore: Math.round(severityWeight(wastedDelta >= 80 ? "high" : "medium") + Math.min(35, wastedDelta / 3)),
        title: `Wasted React re-render storm: ${wastedDelta} unchanged fibers rendered on "${target.label}"`,
        attribution: `input:${target.label}`,
        detail: `Single keystroke in "${target.label}" triggered ${post.commits - pre.commits} React commit(s) and ${wastedDelta} wasted fiber renders with identical props/state.`,
        metric: { name: "wasted_react_fibers", value: wastedDelta, unit: "fibers", threshold: 30 },
        fixHint: `Memoize sibling subtrees or localize input state for "${target.label}" so typing does not re-render unrelated trees.`,
        verifySpec: {
          url: ctx.url,
          layer: "perf:renders",
          checkId: `wasted-fibers:${target.label}`,
          baselineValue: wastedDelta
        }
      })
    } else if (post.dom.mutatedNodes >= 160) {
      findings.push({
        id: makeFindingId("perf:renders", `dom-fanout:${post.dom.topSubtree}`),
        layer: "perf:renders",
        kind: "perf",
        severity: post.dom.mutatedNodes >= 350 ? "high" : "medium",
        confidence: 0.92,
        impactScore: Math.round(severityWeight(post.dom.mutatedNodes >= 350 ? "high" : "medium") + Math.min(40, post.dom.mutatedNodes / 10)),
        title: `Render fan-out storm: ${post.dom.mutatedNodes} DOM nodes mutated on single keystroke in "${target.label}"`,
        attribution: post.dom.topSubtree,
        detail: `Typing one character in "${target.label}" mutated ${post.dom.mutatedNodes} DOM nodes across ${post.dom.mutationBatches} batch(es), centered in ${post.dom.topSubtree}.`,
        metric: { name: "input_dom_mutations", value: post.dom.mutatedNodes, unit: "nodes", threshold: 160 },
        fixHint: `Avoid full-list DOM rebuilds inside ${post.dom.topSubtree} on every keystroke; diff keyed rows or debounce filtering.`,
        verifySpec: {
          url: ctx.url,
          layer: "perf:renders",
          checkId: `dom-fanout:${post.dom.topSubtree}`,
          baselineValue: post.dom.mutatedNodes
        }
      })
    }

    return findings
  }
}
