import { describe, expect, it } from "vitest"
import { BUILTIN_LAYERS, resolveLayers } from "../packages/scout/src/layers/runner.ts"

describe("a11y:wcag layer registration", () => {
  it("is wired into fast, bugs, deep, and dedicated a11y packs", () => {
    expect(resolveLayers(BUILTIN_LAYERS, "fast", null).map((l) => l.id)).toContain("a11y:wcag")
    expect(resolveLayers(BUILTIN_LAYERS, "bugs", null).map((l) => l.id)).toContain("a11y:wcag")
    expect(resolveLayers(BUILTIN_LAYERS, "a11y", null).map((l) => l.id)).toEqual(["ui:matrix", "a11y:wcag"])
  })
})
