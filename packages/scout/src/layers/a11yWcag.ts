import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

type A11yIssue = {
  readonly rule: string
  readonly criterion: string
  readonly severity: "high" | "medium"
  readonly selector: string
  readonly title: string
  readonly detail: string
  readonly fixHint: string
}

export const runA11yAuditInPage = (): A11yIssue[] => {
  const issues: A11yIssue[] = []
  const seen = new Set<string>()
  const push = (issue: A11yIssue) => {
    const key = `${issue.rule}:${issue.selector}`
    if (seen.has(key)) return
    seen.add(key)
    issues.push(issue)
  }

  const isVisuallyClippedSrOnly = (el: Element): boolean => {
    if (el.classList.contains("sr-only")) return true
    const s = getComputedStyle(el)
    if (s.clip === "rect(0px, 0px, 0px, 0px)" || s.clipPath === "inset(50%)") return true
    const r = el.getBoundingClientRect()
    return r.width <= 1 && r.height <= 1 && s.overflow === "hidden"
  }

  const isVisible = (el: Element): boolean => {
    const s = getComputedStyle(el)
    if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) < 0.05) return false
    if (el.closest("[inert], [aria-hidden='true']")) return false
    const r = el.getBoundingClientRect()
    return r.width > 0 && r.height > 0
  }

  const describe = (el: Element): string => {
    const tag = el.tagName.toLowerCase()
    const testid = el.getAttribute("data-testid")
    if (testid) return `${tag}[data-testid="${testid}"]`
    if (el.id) return `${tag}#${el.id}`
    const cls =
      typeof el.className === "string" && el.className.trim()
        ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".")
        : ""
    return `${tag}${cls}`.slice(0, 56)
  }

  const getAccessibleName = (el: Element): string => {
    const aria = el.getAttribute("aria-label")
    if (aria && aria.trim()) return aria.trim()
    const labelledBy = el.getAttribute("aria-labelledby")
    if (labelledBy) {
      const parts = labelledBy
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
        .filter(Boolean)
      if (parts.length > 0) return parts.join(" ")
    }
    if (el.id) {
      const lbl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`)
      if (lbl?.textContent?.trim()) return lbl.textContent.trim()
    }
    const parentLabel = el.closest("label")
    if (parentLabel?.textContent?.trim()) return parentLabel.textContent.trim()
    const title = el.getAttribute("title")
    if (title && title.trim()) return title.trim()
    const imgAlt = el.querySelector("img[alt]")?.getAttribute("alt")
    if (imgAlt && imgAlt.trim()) return imgAlt.trim()
    const text = (el.textContent ?? "").trim()
    if (text) return text
    return ""
  }

  const parseRgba = (raw: string): [number, number, number, number] | null => {
    const m = raw.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/i)
    if (!m) return null
    let a = 1
    if (m[4] !== undefined) {
      a = m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4])
    }
    return [Number(m[1]), Number(m[2]), Number(m[3]), Number.isFinite(a) ? a : 1]
  }

  const luminance = (r: number, g: number, b: number): number => {
    const ch = [r, g, b].map((v) => {
      const x = v / 255
      return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)
    })
    return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!
  }

  const contrastRatio = (fg: [number, number, number], bg: [number, number, number]): number => {
    const l1 = luminance(fg[0], fg[1], fg[2])
    const l2 = luminance(bg[0], bg[1], bg[2])
    const hi = Math.max(l1, l2)
    const lo = Math.min(l1, l2)
    return (hi + 0.05) / (lo + 0.05)
  }

  const resolveBg = (el: Element): [number, number, number] => {
    let cur: Element | null = el
    while (cur) {
      const s = getComputedStyle(cur)
      const bgImg = s.backgroundImage || ""
      if (bgImg.includes("gradient(")) {
        const colors = bgImg.match(/rgba?\([^)]+\)/g) ?? []
        for (const c of colors) {
          const parsed = parseRgba(c)
          if (parsed && parsed[3] >= 0.85) return [parsed[0], parsed[1], parsed[2]]
        }
      }
      const parsed = parseRgba(s.backgroundColor)
      if (parsed && parsed[3] >= 0.85) return [parsed[0], parsed[1], parsed[2]]
      cur = cur.parentElement
    }
    return [255, 255, 255]
  }

  const lang = document.documentElement.getAttribute("lang")?.trim() ?? ""
  if (!lang) {
    push({
      rule: "html-has-lang",
      criterion: "WCAG 3.1.1",
      severity: "medium",
      selector: "html",
      title: "Missing lang attribute on <html>",
      detail: "Document root <html> has no lang attribute; screen readers cannot select the right voice.",
      fixHint: 'Add lang="en" (or the page language) to <html>.'
    })
  }

  if (!(document.title || "").trim()) {
    push({
      rule: "document-title",
      criterion: "WCAG 2.4.2",
      severity: "medium",
      selector: "head > title",
      title: "Missing non-empty <title>",
      detail: "Document has no non-empty <title> element.",
      fixHint: "Set a descriptive <title> for the page."
    })
  }

  const hasMain = Boolean(document.querySelector("main, [role='main']"))
  if (!hasMain && (document.body?.innerText?.trim().length ?? 0) > 80) {
    push({
      rule: "landmark-main",
      criterion: "WCAG 1.3.1",
      severity: "medium",
      selector: "body",
      title: "Missing <main> landmark",
      detail: 'Page has no <main> or role="main" landmark for keyboard/screen-reader skip navigation.',
      fixHint: "Wrap the primary page content in a <main> element."
    })
  }

  const imgs = Array.from(document.querySelectorAll("img"))
  let missingAltCount = 0
  for (const img of imgs) {
    if (!isVisible(img)) continue
    const role = img.getAttribute("role")
    if (role === "presentation" || role === "none") continue
    if (!img.hasAttribute("alt")) {
      missingAltCount++
      if (missingAltCount <= 3) {
        const src = (img.getAttribute("src") ?? "").slice(0, 48)
        push({
          rule: "image-alt",
          criterion: "WCAG 1.1.1",
          severity: "high",
          selector: describe(img),
          title: `Image missing alt attribute (${src || describe(img)})`,
          detail: `Visible <img> has no alt attribute. Use alt="..." for informative images or alt="" for decorative ones.`,
          fixHint: `Add an alt attribute to ${describe(img)}.`
        })
      }
    }
  }

  const controls = Array.from(
    document.querySelectorAll("button, a[href], [role='button'], [role='link'], [role='tab']")
  )
  let unnamedControls = 0
  let tinyTargets = 0
  for (const el of controls) {
    if (!isVisible(el)) continue
    const name = getAccessibleName(el)
    if (!name) {
      unnamedControls++
      if (unnamedControls <= 3) {
        push({
          rule: "button-name",
          criterion: "WCAG 4.1.2",
          severity: "high",
          selector: describe(el),
          title: `Interactive ${el.tagName.toLowerCase()} has no accessible name`,
          detail: `${describe(el)} has no visible text, aria-label, aria-labelledby, title, or img alt.`,
          fixHint: `Add visible text or aria-label="..." to ${describe(el)}.`
        })
      }
    }
    const r = el.getBoundingClientRect()
    const isInlineLink = el.tagName === "A" && Boolean(el.closest("p, li, dd, blockquote"))
    if (!isInlineLink && !isVisuallyClippedSrOnly(el) && (r.width < 24 || r.height < 24)) {
      tinyTargets++
      if (tinyTargets <= 2) {
        push({
          rule: "target-size",
          criterion: "WCAG 2.5.8",
          severity: "medium",
          selector: describe(el),
          title: `Undersized touch target (${Math.round(r.width)}x${Math.round(r.height)}px < 24px) on "${(name || describe(el)).slice(0, 28)}"`,
          detail: `${describe(el)} measures ${Math.round(r.width)}x${Math.round(r.height)}px, below WCAG 2.2 AA minimum 24x24px.`,
          fixHint: `Increase padding or min-w/min-h on ${describe(el)} to at least 24x24px.`
        })
      }
    }
  }

  const inputs = Array.from(
    document.querySelectorAll(
      "input:not([type='hidden']):not([type='submit']):not([type='button']):not([type='reset']), select, textarea"
    )
  )
  let unlabeledInputs = 0
  for (const inp of inputs) {
    if (!isVisible(inp)) continue
    if (!getAccessibleName(inp)) {
      unlabeledInputs++
      if (unlabeledInputs <= 3) {
        push({
          rule: "form-label",
          criterion: "WCAG 1.3.1",
          severity: "high",
          selector: describe(inp),
          title: `Form control missing label (${describe(inp)})`,
          detail: `${describe(inp)} has no associated <label>, aria-label, or aria-labelledby (placeholder alone is not a label).`,
          fixHint: `Associate a <label for="..."> or add aria-label="..." on ${describe(inp)}.`
        })
      }
    }
  }

  const idCounts = new Map<string, number>()
  for (const el of Array.from(document.querySelectorAll("[id]"))) {
    const id = el.id
    if (id) idCounts.set(id, (idCounts.get(id) ?? 0) + 1)
  }
  const dupIds = Array.from(idCounts.entries()).filter(([, n]) => n > 1)
  if (dupIds.length > 0) {
    const sample = dupIds
      .slice(0, 3)
      .map(([id, n]) => `#${id} (${n}x)`)
      .join(", ")
    push({
      rule: "duplicate-id",
      criterion: "WCAG 4.1.1",
      severity: "medium",
      selector: `#${dupIds[0]![0]}`,
      title: `Duplicate DOM id(s): ${sample}`,
      detail: `Multiple elements share the same id (${sample}), breaking aria-labelledby and label[for] associations.`,
      fixHint: "Make every DOM id unique."
    })
  }

  const headings = Array.from(document.querySelectorAll("h1, h2, h3, h4, h5, h6")).filter(isVisible)
  let prevLevel = 0
  for (const h of headings) {
    const lvl = Number(h.tagName.slice(1))
    if (prevLevel > 0 && lvl - prevLevel > 1) {
      push({
        rule: "heading-order",
        criterion: "WCAG 1.3.1",
        severity: "medium",
        selector: describe(h),
        title: `Skipped heading level: <h${prevLevel}> -> <h${lvl}>`,
        detail: `Heading "${(h.textContent ?? "").trim().slice(0, 40)}" jumps from h${prevLevel} to h${lvl}.`,
        fixHint: `Use <h${prevLevel + 1}> instead of <h${lvl}> or insert the intermediate heading.`
      })
      break
    }
    prevLevel = lvl
  }

  const textEls = Array.from(document.querySelectorAll("button, a[href], h1, h2, h3, p, label")).slice(0, 120)
  let contrastHits = 0
  for (const el of textEls) {
    if (!isVisible(el) || isVisuallyClippedSrOnly(el)) continue
    const txt = (el.textContent ?? "").trim()
    if (!txt || txt.length > 160) continue
    const s = getComputedStyle(el)
    const fg = parseRgba(s.color)
    if (!fg || fg[3] < 0.7) continue
    const bg = resolveBg(el)
    const ratio = contrastRatio([fg[0], fg[1], fg[2]], bg)
    const fontSize = parseFloat(s.fontSize) || 14
    const fontWeight = Number(s.fontWeight) || 400
    const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700)
    const minRatio = isLarge ? 3.0 : 4.5
    if (ratio < minRatio - 0.15) {
      contrastHits++
      if (contrastHits <= 3) {
        push({
          rule: "color-contrast",
          criterion: "WCAG 1.4.3",
          severity: ratio < 3.0 ? "high" : "medium",
          selector: describe(el),
          title: `Low contrast ${ratio.toFixed(2)}:1 (min ${minRatio}:1) on "${txt.slice(0, 28)}"`,
          detail: `${describe(el)} renders rgb(${fg[0]},${fg[1]},${fg[2]}) on rgb(${bg[0]},${bg[1]},${bg[2]}) (${ratio.toFixed(2)}:1 < ${minRatio}:1).`,
          fixHint: `Darken foreground or lighten background on ${describe(el)} to reach >= ${minRatio}:1.`
        })
      }
    }
  }

  return issues
}

export const a11yWcagLayer: ScoutLayer = {
  id: "a11y:wcag",
  kind: "bug",
  needs: ["dom"],
  run: async (ctx) => {
    const issues = (await ctx.page.evaluate(runA11yAuditInPage).catch(() => [])) as A11yIssue[]
    return issues.map((issue) => ({
      id: makeFindingId("a11y:wcag", `${issue.rule}:${issue.selector}`),
      layer: "a11y:wcag",
      kind: "bug" as const,
      severity: issue.severity,
      confidence: 0.95,
      impactScore: Math.round(severityWeight(issue.severity) + (issue.severity === "high" ? 18 : 8)),
      title: `[${issue.criterion}] ${issue.title}`,
      attribution: `${issue.rule} on ${issue.selector}`,
      detail: issue.detail,
      fixHint: issue.fixHint,
      verifySpec: {
        url: ctx.url,
        layer: "a11y:wcag",
        checkId: `${issue.rule}:${issue.selector}`
      }
    }))
  }
}
