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

    const tabGroups = (await ctx.page
      .evaluate(() => {
        const groups: Array<{
          groupId: string
          buttons: Array<{ label: string; selector: string; top: number; left: number; height: number }>
        }> = []
        const seen = new Set<Element>()
        const candidates = Array.from(document.querySelectorAll('[role="tablist"], div, nav'))
        for (const container of candidates) {
          if (seen.has(container)) continue
          const directBtns = Array.from(container.children).filter(
            (el) => el.tagName === "BUTTON" || el.getAttribute("role") === "tab"
          )
          if (directBtns.length < 2 || directBtns.length > 6) continue
          const style = getComputedStyle(container)
          if (!/flex|grid/.test(style.display)) continue
          const rects = directBtns.map((b) => b.getBoundingClientRect())
          if (rects.some((r) => r.width < 12 || r.height < 12 || r.height > 64)) continue
          const allSameRow = rects.every((r) => Math.abs(r.top - rects[0]!.top) <= 6)
          if (!allSameRow) continue
          const labels = directBtns.map((b) => (b.textContent || b.getAttribute("aria-label") || "").trim())
          if (labels.some((l) => !l || /delete|remove|logout|sign out|submit|pay|run|reset/i.test(l))) continue
          seen.add(container)
          const buttons = directBtns.map((b, idx) => {
            const r = rects[idx]!
            const testid = b.getAttribute("data-testid")
            const selector = testid
              ? `[data-testid=${JSON.stringify(testid)}]`
              : `button:has-text(${JSON.stringify(labels[idx]!)})`
            return {
              label: labels[idx]!,
              selector,
              top: Math.round(r.top + window.scrollY),
              left: Math.round(r.left + window.scrollX),
              height: Math.round(r.height)
            }
          })
          groups.push({ groupId: labels.join(" | "), buttons })
          if (groups.length >= 3) break
        }
        return groups
      })
      .catch(() => [])) as Array<{
      groupId: string
      buttons: Array<{ label: string; selector: string; top: number; left: number; height: number }>
    }>

    for (const group of tabGroups) {
      for (const btn of group.buttons.slice(1)) {
        const before = (await ctx.page
          .evaluate(
            ({ firstSel, activeSel }: { firstSel: string; activeSel: string }) => {
              const first = document.querySelector(firstSel)
              const active = document.querySelector(activeSel)
              if (!first || !active) return null
              const fr = first.getBoundingClientRect()
              const ar = active.getBoundingClientRect()
              return {
                firstTop: Math.round(fr.top + window.scrollY),
                firstLeft: Math.round(fr.left + window.scrollX),
                activeTop: Math.round(ar.top + window.scrollY)
              }
            },
            { firstSel: group.buttons[0]!.selector, activeSel: btn.selector }
          )
          .catch(() => null)) as { firstTop: number; firstLeft: number; activeTop: number } | null
        if (!before) continue
        await ctx.page.locator(btn.selector).first().click({ timeout: 1200 }).catch(() => {})
        await ctx.page.waitForTimeout(80)
        const after = (await ctx.page
          .evaluate(
            ({ firstSel, activeSel }: { firstSel: string; activeSel: string }) => {
              const first = document.querySelector(firstSel)
              const active = document.querySelector(activeSel)
              if (!first || !active) return null
              const fr = first.getBoundingClientRect()
              const ar = active.getBoundingClientRect()
              return {
                firstTop: Math.round(fr.top + window.scrollY),
                firstLeft: Math.round(fr.left + window.scrollX),
                activeTop: Math.round(ar.top + window.scrollY)
              }
            },
            { firstSel: group.buttons[0]!.selector, activeSel: btn.selector }
          )
          .catch(() => null)) as { firstTop: number; firstLeft: number; activeTop: number } | null
        if (!after) continue
        const jumpY = Math.max(Math.abs(after.firstTop - before.firstTop), Math.abs(after.activeTop - before.activeTop))
        const jumpX = Math.abs(after.firstLeft - before.firstLeft)
        if (jumpY >= 8 || jumpX >= 24) {
          findings.push({
            id: makeFindingId("ui:matrix", `menu-layout-shift:${group.groupId}:${btn.label}`),
            layer: "ui:matrix",
            kind: "bug",
            severity: jumpY >= 24 || jumpX >= 60 ? "high" : "medium",
            confidence: 0.96,
            impactScore: Math.round(severityWeight(jumpY >= 24 || jumpX >= 60 ? "high" : "medium") + Math.min(35, jumpY)),
            title: `Menu layout shift on "${btn.label}": tab bar jumped ${jumpY}px vertically, ${jumpX}px horizontally`,
            attribution: `${btn.selector} in [${group.groupId}]`,
            detail: `Clicking "${btn.label}" shifted the switcher bar from (${before.firstLeft}, ${before.firstTop}) to (${after.firstLeft}, ${after.firstTop}) — dynamic sibling text likely wrapped the flex header onto a second line.`,
            metric: { name: "menu_shift_px", value: Math.max(jumpY, jumpX), unit: "px", threshold: 8 },
            repro: [`Open ${ctx.url}`, `Click "${btn.label}" (${btn.selector})`],
            fixHint: "Give the switcher its own non-wrapping header row or reserve fixed width/height so sibling subtitle length cannot wrap the menu.",
            verifySpec: {
              url: ctx.url,
              layer: "ui:matrix",
              checkId: `menu-layout-shift:${group.groupId}:${btn.label}`,
              baselineValue: Math.max(jumpY, jumpX)
            }
          })
          break
        }
      }
      await ctx.page.locator(group.buttons[0]!.selector).first().click({ timeout: 1000 }).catch(() => {})
    }

    return findings
  }
}
