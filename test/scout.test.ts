import { describe, expect, it } from "vitest"
import {
  isPreviewEnvironment,
  mountScoutDiagnostics,
  redactSecrets
} from "../packages/scout/src/index"

describe("scout preview guard", () => {
  it("enables on preview hosts and refuses plain production domains", () => {
    expect(isPreviewEnvironment("127.0.0.1")).toBe(true)
    expect(isPreviewEnvironment("localhost")).toBe(true)
    expect(isPreviewEnvironment("pr-42.acme.pages.dev")).toBe(true)
    expect(isPreviewEnvironment("preview.acme.com")).toBe(true)
    expect(isPreviewEnvironment("acme.com", "?scout=1")).toBe(true)
    expect(isPreviewEnvironment("acme.com", "")).toBe(false)
    expect(isPreviewEnvironment("app.acme.com", "")).toBe(false)
  })

  it("refuses to mount when disabled", async () => {
    const handle = mountScoutDiagnostics({
      appName: "prod-app",
      enabled: false,
      getState: () => ({ ok: true })
    })
    expect(handle.active).toBe(false)
    expect(handle.listTools()).toEqual([])
    const res = await handle.callTool("diag_health")
    expect(String(res.error)).toContain("disabled")
    handle.dispose()
  })
})

describe("redactSecrets", () => {
  it("strips secret-shaped keys recursively", () => {
    const out = redactSecrets({
      route: "/checkout",
      sessionId: "abc",
      authCookie: "xyz",
      nested: {
        apiKey: "123",
        userPassword: "pw",
        safeCount: 4
      },
      list: [{ bearerHeader: "b", name: "ok" }]
    }) as Record<string, unknown>
    expect(out.route).toBe("/checkout")
    expect(out.sessionId).toBe("[REDACTED]")
    expect(out.authCookie).toBe("[REDACTED]")
    expect((out.nested as Record<string, unknown>).apiKey).toBe("[REDACTED]")
    expect((out.nested as Record<string, unknown>).userPassword).toBe("[REDACTED]")
    expect((out.nested as Record<string, unknown>).safeCount).toBe(4)
    expect(((out.list as Record<string, unknown>[])[0] ?? {}).bearerHeader).toBe("[REDACTED]")
    expect(((out.list as Record<string, unknown>[])[0] ?? {}).name).toBe("ok")
  })
})

describe("mountScoutDiagnostics tools", () => {
  it("evaluates invariants, runs actions, and builds deterministic repro tickets", async () => {
    let uiTotal = 4900
    let payloadTotal = 4900
    const handle = mountScoutDiagnostics({
      appName: "checkout-test",
      previewRef: "pr-9.pages.dev",
      gitSha: "abc1234",
      enabled: true,
      getState: () => ({
        sessionId: "s-1",
        uiTotal,
        payloadTotal
      }),
      invariants: [
        {
          id: "checkout_total_matches_payload",
          title: "Total matches payload",
          severity: "critical",
          check: () => ({
            ok: uiTotal === payloadTotal,
            expected: `${uiTotal} === ${payloadTotal}`,
            actual: `${uiTotal} vs ${payloadTotal}`,
            detail: uiTotal === payloadTotal ? "ok" : "silent mismatch"
          })
        }
      ],
      actions: [
        {
          name: "apply_coupon",
          description: "Apply SAVE50",
          run: () => {
            uiTotal = 2450
            return { uiTotal, payloadTotal }
          }
        }
      ]
    })

    expect(handle.listTools().map((t) => t.name)).toEqual([
      "diag_health",
      "diag_state",
      "diag_invariants",
      "diag_action",
      "diag_repro_ticket"
    ])

    const before = await handle.callTool("diag_invariants")
    expect(before.failed).toBe(0)

    const actionRes = await handle.callTool("diag_action", { name: "apply_coupon" })
    expect(actionRes.ok).toBe(true)

    const stateRes = await handle.callTool("diag_state")
    expect((stateRes.state as Record<string, unknown>).sessionId).toBe("[REDACTED]")

    const after = await handle.callTool("diag_invariants")
    expect(after.failed).toBe(1)

    const ticket = await handle.callTool("diag_repro_ticket")
    expect(ticket.failingCount).toBe(1)
    expect(ticket.failingIds).toEqual(["checkout_total_matches_payload"])
    expect(String(ticket.markdown)).toContain("checkout_total_matches_payload")

    handle.dispose()
  })
})
