import { describe, expect, it } from "vitest"
import { buildCliArgsForMcpTool, handleMcpRequest, SCOUT_MCP_TOOLS } from "../packages/scout/src/mcp.ts"

describe("scout MCP stdio server", () => {
  it("handles initialize and lists all five scout tools", async () => {
    const noop = async () => ({ stdout: "{}", exitCode: 0 })
    const init = await handleMcpRequest({ jsonrpc: "2.0", id: 1, method: "initialize" }, noop)
    expect(init?.result).toMatchObject({ serverInfo: { name: "scout" } })

    const list = await handleMcpRequest({ jsonrpc: "2.0", id: 2, method: "tools/list" }, noop)
    const tools = (list?.result as { tools: typeof SCOUT_MCP_TOOLS }).tools
    expect(tools.map((t) => t.name)).toEqual(["scout_sweep", "scout_verify", "scout_bench", "scout_ab", "scout_hunt"])
  })

  it("builds CLI argv cleanly and returns structured text output from tools/call", async () => {
    expect(
      buildCliArgsForMcpTool("scout_sweep", {
        url: "https://example.com",
        pack: "deep",
        spock: "checkout.spock"
      })
    ).toEqual(["sweep", "https://example.com", "--json", "--inject", "--pack", "deep", "--spock", "checkout.spock"])

    const seen: string[][] = []
    const res = await handleMcpRequest(
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "scout_verify", arguments: { id: "f_12345678" } }
      },
      async (cliArgs) => {
        seen.push([...cliArgs])
        return { stdout: JSON.stringify({ status: "FIXED", id: "f_12345678" }), exitCode: 0 }
      }
    )
    expect(seen).toEqual([["verify", "f_12345678", "--json"]])
    expect((res?.result as { isError: boolean }).isError).toBe(false)
    expect((res?.result as { content: Array<{ text: string }> }).content[0]?.text).toContain("FIXED")
  })
})
