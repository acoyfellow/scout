import { readFileSync } from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { Window } from "happy-dom"
import { runA11yAuditInPage } from "../packages/scout/src/layers/a11yWcag.ts"

describe("scout bughunt fixes", () => {
  it("excludes visually hidden sr-only skip links from WCAG target-size violations", () => {
    const win = new Window()
    const prevDoc = globalThis.document
    const prevGCS = globalThis.getComputedStyle
    const prevCSS = globalThis.CSS
    globalThis.document = win.document as unknown as Document
    globalThis.getComputedStyle = win.getComputedStyle.bind(win) as unknown as typeof getComputedStyle
    globalThis.CSS = { escape: (v: string) => v } as unknown as typeof CSS
    try {
      win.document.documentElement.setAttribute("lang", "en")
      win.document.title = "Test App"
      win.document.body.innerHTML = `<a href="#main" class="sr-only" style="opacity:1">Skip to content</a><main id="main"><button type="button" id="tiny" style="opacity:1">x</button></main>`
      const skip = win.document.querySelector("a.sr-only")!
      skip.getBoundingClientRect = () => ({ width: 1, height: 1, top: 0, left: 0, right: 1, bottom: 1, x: 0, y: 0, toJSON() { return {} } }) as unknown as ReturnType<typeof skip.getBoundingClientRect>
      const tiny = win.document.querySelector("#tiny")!
      tiny.getBoundingClientRect = () => ({ width: 14, height: 14, top: 10, left: 10, right: 24, bottom: 24, x: 10, y: 10, toJSON() { return {} } }) as unknown as ReturnType<typeof tiny.getBoundingClientRect>

      const issues = runA11yAuditInPage()
      const targets = issues.filter((i) => i.rule === "target-size")
      expect(targets.some((i) => i.selector.includes("sr-only"))).toBe(false)
      expect(targets.some((i) => i.selector === "button#tiny")).toBe(true)
    } finally {
      globalThis.document = prevDoc
      globalThis.getComputedStyle = prevGCS
      globalThis.CSS = prevCSS
    }
  })

  it("scopes extraHeaders strictly to targetOrigin in bin/scout.mjs", () => {
    const cliSrc = readFileSync(path.resolve(process.cwd(), "bin/scout.mjs"), "utf8")
    expect(cliSrc).toContain("new URL(req.url()).origin === targetOrigin.origin")
    expect(cliSrc).not.toContain("extraHTTPHeaders: extraHeaders")
  })

  it("compares net-new visible non-inert dialogs in metaSymmetry", () => {
    const symSrc = readFileSync(path.resolve(process.cwd(), "packages/scout/src/layers/metaSymmetry.ts"), "utf8")
    expect(symSrc).toContain("preOpenDialogs")
    expect(symSrc).toContain("openDialogs > preOpenDialogs")
    expect(symSrc).toContain('d.hasAttribute("inert")')
  })

  it("seeds an HTML-tag probe in sec:taint so sanitized markdown does not false-positive as DOM-XSS", () => {
    const taintSrc = readFileSync(path.resolve(process.cwd(), "packages/scout/src/layers/secTaint.ts"), "utf8")
    expect(taintSrc).toContain("TAINT_XSS_PROBE")
    expect(taintSrc).toContain("<x-scout-taint")
    expect(taintSrc).toContain("str.includes(XSS_PROBE)")
  })
})
