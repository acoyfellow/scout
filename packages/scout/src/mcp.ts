import { execFile } from "node:child_process"
import { promisify } from "node:util"
import { createInterface } from "node:readline"

const execFileAsync = promisify(execFile)

export type McpToolSpec = {
  readonly name: string
  readonly description: string
  readonly inputSchema: Record<string, unknown>
}

export const SCOUT_MCP_TOOLS: readonly McpToolSpec[] = [
  {
    name: "scout_sweep",
    description:
      "Run Scout's pluggable bug, performance, leak, security, and formal spec layers against a live URL and return ranked findings with verify IDs.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Target URL to sweep" },
        pack: {
          type: "string",
          enum: ["fast", "deep", "perf", "bugs", "a11y", "chaos", "agent", "frontier", "mutate", "all"],
          description: "Layer pack (default: fast)"
        },
        layers: {
          type: "array",
          items: { type: "string" },
          description: "Explicit layer IDs (e.g. cdp:coverage, perf:trace, perf:wire, perf:boot, perf:renders, mem:leaks, spec:spock)"
        },
        inject: { type: "boolean", description: "Inject Scout WebMCP harness zero-install (default: true)" },
        spock: { type: "string", description: "Optional path to a .spock formal specification file" },
        spockMap: { type: "string", description: "Optional path to a state/action mapper .mjs module for Spock" },
        semguard: { type: "string", description: "Optional repo root directory to check with local semguard" },
        throttle: { type: "string", description: "Optional CDP throttle spec, e.g. cpu=4,net=fast3g" }
      },
      required: ["url"]
    }
  },
  {
    name: "scout_verify",
    description: "Re-check a single finding ID from .scout/findings/<id>.json in ~2s and report FIXED or STILL_FAILING.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Finding ID (e.g. f_ea213231) or path to receipt JSON" }
      },
      required: ["id"]
    }
  },
  {
    name: "scout_bench",
    description: "Benchmark real browser load, FCP, CLS, transfer bytes, and blocking time with optional CPU/network throttling and A/B diff.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Target URL to benchmark" },
        vs: { type: "string", description: "Optional baseline URL for A/B delta comparison" },
        throttle: { type: "string", description: "Optional throttle spec, e.g. cpu=4,net=fast3g" },
        runs: { type: "number", description: "Number of runs (default: 3)" },
        inject: { type: "boolean", description: "Inject Scout harness zero-install (default: true)" }
      },
      required: ["url"]
    }
  },
  {
    name: "scout_ab",
    description:
      "Run alternating A B / B A sweeps with host contention sampling and MAD noise-floor filtering to detect real regressions without laptop flakiness.",
    inputSchema: {
      type: "object",
      properties: {
        urlA: { type: "string", description: "Baseline URL (A)" },
        urlB: { type: "string", description: "Candidate URL (B)" },
        pairs: { type: "number", description: "Number of alternating pairs (default: 2 => A B B A)" },
        pack: {
          type: "string",
          enum: ["perf", "fast", "deep", "bugs", "a11y"],
          description: "Layer pack (default: perf)"
        }
      },
      required: ["urlA", "urlB"]
    }
  },
  {
    name: "scout_hunt",
    description: "Explore a page's semantic state machine with fault injection and delta-debug shrink failures to minimal repro steps.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "Target URL to fuzz" },
        auto: { type: "boolean", description: "Auto-discover controls and actions (default: true)" },
        steps: { type: "number", description: "Max exploration steps (default: 10)" },
        inject: { type: "boolean", description: "Inject Scout harness zero-install (default: true)" }
      },
      required: ["url"]
    }
  }
]

export const buildCliArgsForMcpTool = (name: string, args: Record<string, unknown>): string[] => {
  if (name === "scout_sweep") {
    const out = ["sweep", String(args.url ?? ""), "--json"]
    if (args.inject !== false) out.push("--inject")
    if (typeof args.pack === "string" && args.pack) out.push("--pack", args.pack)
    if (Array.isArray(args.layers) && args.layers.length > 0) {
      out.push("--layers", args.layers.map(String).join(","))
    }
    if (typeof args.spock === "string" && args.spock) out.push("--spock", args.spock)
    if (typeof args.spockMap === "string" && args.spockMap) out.push("--spock-map", args.spockMap)
    if (typeof args.semguard === "string" && args.semguard) out.push("--semguard", args.semguard)
    if (typeof args.throttle === "string" && args.throttle) out.push("--throttle", args.throttle)
    return out
  }
  if (name === "scout_verify") {
    return ["verify", String(args.id ?? ""), "--json"]
  }
  if (name === "scout_bench") {
    const out = ["bench", String(args.url ?? ""), "--json"]
    if (args.inject !== false) out.push("--inject")
    if (typeof args.vs === "string" && args.vs) out.push("--vs", args.vs)
    if (typeof args.throttle === "string" && args.throttle) out.push("--throttle", args.throttle)
    if (typeof args.runs === "number" && Number.isFinite(args.runs)) out.push("--runs", String(Math.round(args.runs)))
    return out
  }
  if (name === "scout_hunt") {
    const out = ["hunt", String(args.url ?? ""), "--json"]
    if (args.inject !== false) out.push("--inject")
    if (args.auto !== false) out.push("--auto")
    if (typeof args.steps === "number" && Number.isFinite(args.steps)) out.push("--steps", String(Math.round(args.steps)))
    return out
  }
  if (name === "scout_ab") {
    const urlA = String(args.urlA ?? "").trim()
    const urlB = String(args.urlB ?? "").trim()
    if (!urlA || !urlB) throw new Error("scout_ab requires 'urlA' and 'urlB'")
    const out = ["ab", urlA, urlB, "--json", "--inject"]
    if (typeof args.pairs === "number" && Number.isFinite(args.pairs)) out.push("--pairs", String(Math.max(1, Math.round(args.pairs))))
    if (typeof args.pack === "string" && args.pack) out.push("--pack", args.pack)
    return out
  }
  throw new Error(`Unknown Scout MCP tool: ${name}`)
}

export type JsonRpcRequest = {
  readonly jsonrpc?: string
  readonly id?: string | number | null
  readonly method: string
  readonly params?: Record<string, unknown>
}

export type JsonRpcResponse = {
  readonly jsonrpc: "2.0"
  readonly id: string | number | null
  readonly result?: unknown
  readonly error?: { readonly code: number; readonly message: string }
}

export type CliRunner = (cliArgs: readonly string[]) => Promise<{ readonly stdout: string; readonly exitCode: number }>

export const handleMcpRequest = async (
  req: JsonRpcRequest,
  runCli: CliRunner
): Promise<JsonRpcResponse | null> => {
  const id = req.id ?? null

  if (req.method === "notifications/initialized") {
    return null
  }

  if (req.method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "scout", version: "0.1.0" }
      }
    }
  }

  if (req.method === "ping") {
    return { jsonrpc: "2.0", id, result: {} }
  }

  if (req.method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: { tools: SCOUT_MCP_TOOLS }
    }
  }

  if (req.method === "tools/call") {
    const toolName = String(req.params?.name ?? "")
    const toolArgs =
      req.params?.arguments && typeof req.params.arguments === "object"
        ? (req.params.arguments as Record<string, unknown>)
        : {}
    try {
      const cliArgs = buildCliArgsForMcpTool(toolName, toolArgs)
      const res = await runCli(cliArgs)
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: res.stdout || JSON.stringify({ exitCode: res.exitCode }) }],
          isError: res.exitCode >= 2
        }
      }
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: err instanceof Error ? err.message : String(err) }],
          isError: true
        }
      }
    }
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${req.method}` }
  }
}

export const startScoutMcpStdio = (cliEntryPath: string): Promise<void> =>
  new Promise((resolve) => {
    const runCli: CliRunner = async (cliArgs) => {
      try {
        const { stdout } = await execFileAsync(process.execPath, [cliEntryPath, ...cliArgs], {
          encoding: "utf8",
          env: process.env,
          timeout: 110000,
          maxBuffer: 10 * 1024 * 1024
        })
        return { stdout: stdout.trim(), exitCode: 0 }
      } catch (err: any) {
        const stdout = String(err?.stdout ?? "").trim()
        const stderr = String(err?.stderr ?? "").trim()
        return { stdout: stdout || stderr || String(err?.message ?? err), exitCode: Number(err?.code ?? 1) }
      }
    }

    const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
    let pending = 0
    let closed = false
    const maybeDone = () => {
      if (closed && pending === 0) resolve()
    }
    rl.on("line", (line) => {
      const trimmed = line.trim()
      if (!trimmed) return
      let parsed: JsonRpcRequest
      try {
        parsed = JSON.parse(trimmed) as JsonRpcRequest
      } catch {
        process.stdout.write(
          `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`
        )
        return
      }
      pending++
      void handleMcpRequest(parsed, runCli)
        .then((res) => {
          if (res) process.stdout.write(`${JSON.stringify(res)}\n`)
        })
        .finally(() => {
          pending--
          maybeDone()
        })
    })
    rl.on("close", () => {
      closed = true
      maybeDone()
    })
  })
