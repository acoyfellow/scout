import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

export const uiMatrixLayer: ScoutLayer = {
  id: "ui:matrix",
  kind: "bug",
  needs: ["dom", "viewport", "keyboard"],
  run: async (ctx) => {
    const findings: ScoutFinding[] = []
    const origViewport = ctx.page.viewportSize() ?? { width: 1280, height: 800 }

    try {
      await ctx.page.setViewportSize({ width: 390, height: 844 })
      await ctx.page.waitForTimeout(300)

      const mobileAudit = (await ctx.page
        .evaluate(() => {
          const overflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
          const offscreenControls: string[] = []
          for (const el of Array.from(document.querySelectorAll("button, a[href], input, select"))) {
            const s = getComputedStyle(el)
            if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.05) continue
            if (el.closest("[inert], [aria-hidden='true']")) continue
            const r = el.getBoundingClientRect()
            if (r.width < 8 || r.height < 8) continue
            if (r.right > window.innerWidth + 8 && r.left < window.innerWidth) {
              const label = (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40)
              offscreenControls.push(`${label} (+${Math.round(r.right - window.innerWidth)}px)`)
            }
          }
          return { overflowPx, offscreenControls: offscreenControls.slice(0, 4) }
        })
        .catch(() => ({ overflowPx: 0, offscreenControls: [] }))) as {
        overflowPx: number
        offscreenControls: string[]
      }

      if (mobileAudit.overflowPx > 4) {
        findings.push({
          id: makeFindingId("ui:matrix", "mobile-390-overflow"),
          layer: "ui:matrix",
          kind: "bug",
          severity: mobileAudit.overflowPx >= 40 ? "high" : "medium",
          confidence: 0.96,
          impactScore: severityWeight(mobileAudit.overflowPx >= 40 ? "high" : "medium") + 15,
          title: `Mobile horizontal overflow at 390x844: +${mobileAudit.overflowPx}px`,
          attribution: mobileAudit.offscreenControls[0] || "viewport 390x844",
          detail: `At 390px mobile viewport, scrollWidth exceeds innerWidth by ${mobileAudit.overflowPx}px.${mobileAudit.offscreenControls.length ? ` Protruding controls: ${mobileAudit.offscreenControls.join(", ")}` : ""}`,
          metric: { name: "mobile_overflow_px", value: mobileAudit.overflowPx, unit: "px", threshold: 4 },
          repro: ["Resize viewport to 390x844"],
          fixHint: "Add min-w-0, flex-wrap, or overflow-x-auto on wide grids/code blocks/header rows.",
          verifySpec: {
            url: ctx.url,
            layer: "ui:matrix",
            checkId: "mobile-390-overflow",
            baselineValue: mobileAudit.overflowPx
          }
        })
      }
    } finally {
      await ctx.page.setViewportSize(origViewport).catch(() => {})
      await ctx.page.waitForTimeout(200)
    }

    const focusTrace: string[] = []
    for (let i = 0; i < 12; i++) {
      await ctx.page.keyboard.press("Tab").catch(() => {})
      const active = (await ctx.page
        .evaluate(() => {
          const el = document.activeElement
          if (!el || el === document.body) return "BODY"
          const r = el.getBoundingClientRect()
          const id = el.id ? `#${el.id}` : ""
          const txt = (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 24)
          return `${el.tagName}${id}:${txt}@${Math.round(r.x)},${Math.round(r.y)}`
        })
        .catch(() => "BODY")) as string
      focusTrace.push(active)
    }

    const nonBody = focusTrace.filter((x) => x !== "BODY")
    if (nonBody.length >= 6) {
      const unique = new Set(nonBody)
      const tabContext = (await ctx.page
        .evaluate(() => {
          const hasOpenModal = Boolean(document.querySelector("[role='dialog']:not([hidden]), dialog[open]"))
          const focusables = Array.from(
            document.querySelectorAll("a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex='0']")
          ).filter((el) => {
            const s = getComputedStyle(el)
            if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.05) return false
            if (el.closest("[inert], [aria-hidden='true']")) return false
            const r = el.getBoundingClientRect()
            return r.width > 4 && r.height > 4
          })
          const ae = document.activeElement
          const aeLabel = ae ? `${ae.tagName} ${ae.getAttribute("aria-label") || ""} ${ae.className || ""}` : ""
          const isTerminalInput = Boolean(ae && /terminal|xterm/i.test(aeLabel))
          return { hasOpenModal, focusableCount: focusables.length, isTerminalInput }
        })
        .catch(() => ({ hasOpenModal: false, focusableCount: 0, isTerminalInput: false }))) as {
        hasOpenModal: boolean
        focusableCount: number
        isTerminalInput: boolean
      }
      if (unique.size === 1 && !tabContext.hasOpenModal && !tabContext.isTerminalInput && tabContext.focusableCount >= 2) {
        findings.push({
          id: makeFindingId("ui:matrix", `keyboard-focus-trap:${nonBody[0]}`),
          layer: "ui:matrix",
          kind: "bug",
          severity: "high",
          confidence: 0.9,
          impactScore: severityWeight("high") + 15,
          title: `Keyboard Tab focus trap on ${nonBody[0]}`,
          attribution: nonBody[0]!,
          detail: `Pressing Tab 12 times stayed stuck on ${nonBody[0]} with no modal open.`,
          repro: ["Press Tab 12 times from initial load"],
          fixHint: "Do not preventDefault() on Tab or force focus back onto one control outside an active dialog.",
          verifySpec: {
            url: ctx.url,
            layer: "ui:matrix",
            checkId: `keyboard-focus-trap:${nonBody[0]}`
          }
        })
      }
    }

    return findings
  }
}
