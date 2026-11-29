export type ScoutSeverity = "critical" | "high" | "medium" | "low"

export type ScoutInvariantOutcome = {
  readonly ok: boolean
  readonly expected: string
  readonly actual: string
  readonly detail: string
}

export type ScoutInvariant = {
  readonly id: string
  readonly title: string
  readonly severity: ScoutSeverity
  readonly check: () => ScoutInvariantOutcome
}

export type ScoutInvariantResult = ScoutInvariantOutcome & {
  readonly id: string
  readonly title: string
  readonly severity: ScoutSeverity
}

export type ScoutAction = {
  readonly name: string
  readonly description: string
  readonly run: (input: Record<string, unknown>) => Promise<Record<string, unknown>> | Record<string, unknown>
}

export type ScoutNetworkEvent = {
  readonly id: number
  readonly method: string
  readonly url: string
  readonly status: number
  readonly ok: boolean
  readonly durationMs: number
  readonly at: string
}

export type ScoutErrorEvent = {
  readonly id: number
  readonly kind: "console" | "window" | "rejection"
  readonly message: string
  readonly at: string
}

export type WebMcpToolDefinition = {
  readonly name: string
  readonly description: string
  readonly inputSchema: Record<string, unknown>
  readonly execute: (input: Record<string, unknown>) => Promise<Record<string, unknown>>
}

export type ScoutToolCallLog = {
  readonly id: number
  readonly tool: string
  readonly input: Record<string, unknown>
  readonly output: Record<string, unknown>
  readonly durationMs: number
  readonly at: string
}

export type ScoutConfig = {
  readonly appName: string
  readonly previewRef?: string
  readonly gitSha?: string
  readonly enabled?: boolean
  readonly getState: () => Record<string, unknown>
  readonly invariants?: readonly ScoutInvariant[]
  readonly actions?: readonly ScoutAction[]
  readonly checkOverflowElement?: () => HTMLElement | null
  readonly onToolCall?: (entry: ScoutToolCallLog) => void
}

export type ScoutHandle = {
  readonly active: boolean
  readonly mountedHosts: readonly string[]
  readonly listTools: () => readonly Omit<WebMcpToolDefinition, "execute">[]
  readonly callTool: (name: string, input?: Record<string, unknown>) => Promise<Record<string, unknown>>
  readonly getRecentCalls: () => readonly ScoutToolCallLog[]
  readonly clearTelemetry: () => void
  readonly dispose: () => void
}

type ModelContextHost = {
  registerTool?: (tool: WebMcpToolDefinition) => void
}

const SECRET_KEY_RE = /(token|secret|cookie|password|passwd|auth|api[_-]?key|session|bearer)/i

export const isPreviewEnvironment = (hostname: string, search = ""): boolean => {
  const host = hostname.toLowerCase()
  if (search.includes("scout=1")) return true
  if (host === "localhost" || host === "127.0.0.1" || host === "::1") return true
  if (host.endsWith(".pages.dev") || host.endsWith(".workers.dev")) return true
  if (host.startsWith("preview.") || host.startsWith("pr-") || host.includes(".preview.")) return true
  return false
}

export const redactSecrets = (value: unknown, depth = 0): unknown => {
  if (depth > 8 || value === null || value === undefined) return value
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item, depth + 1))
  if (typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_RE.test(k)) {
        out[k] = "[REDACTED]"
      } else {
        out[k] = redactSecrets(v, depth + 1)
      }
    }
    return out
  }
  return value
}

const sanitizeUrl = (raw: string): string => {
  try {
    const u = new URL(raw, typeof window !== "undefined" ? window.location.origin : "http://localhost")
    for (const key of [...u.searchParams.keys()]) {
      if (SECRET_KEY_RE.test(key)) u.searchParams.set(key, "REDACTED")
    }
    return `${u.pathname}${u.search}`
  } catch {
    return raw
  }
}

const formatErrorArgs = (args: readonly unknown[]): string =>
  args
    .map((a) => {
      if (a instanceof Error) return a.message
      if (typeof a === "string") return a
      try {
        return JSON.stringify(redactSecrets(a))
      } catch {
        return String(a)
      }
    })
    .join(" ")

export const mountScoutDiagnostics = (config: ScoutConfig): ScoutHandle => {
  const win = typeof window !== "undefined" ? window : undefined
  const doc = typeof document !== "undefined" ? document : undefined

  const enabled =
    config.enabled ??
    (win ? isPreviewEnvironment(win.location.hostname, win.location.search) : true)

  if (!enabled) {
    return {
      active: false,
      mountedHosts: [],
      listTools: () => [],
      callTool: async () => ({ error: "scout diagnostics disabled outside preview environment" }),
      getRecentCalls: () => [],
      clearTelemetry: () => {},
      dispose: () => {}
    }
  }

  let seq = 1
  const errors: ScoutErrorEvent[] = []
  const network: ScoutNetworkEvent[] = []
  const callLogs: ScoutToolCallLog[] = []

  const pushBounded = <T>(arr: T[], item: T, max = 50) => {
    arr.push(item)
    if (arr.length > max) arr.shift()
  }

  const origConsoleError = console.error.bind(console)
  console.error = (...args: unknown[]) => {
    pushBounded(errors, {
      id: seq++,
      kind: "console",
      message: formatErrorArgs(args),
      at: new Date().toISOString()
    })
    origConsoleError(...args)
  }

  const onWindowError = (event: ErrorEvent) => {
    pushBounded(errors, {
      id: seq++,
      kind: "window",
      message: event.message || "Unhandled window error",
      at: new Date().toISOString()
    })
  }

  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason instanceof Error ? event.reason.message : String(event.reason)
    pushBounded(errors, {
      id: seq++,
      kind: "rejection",
      message: reason,
      at: new Date().toISOString()
    })
  }

  let origFetch: typeof fetch | null = null
  if (win && typeof win.fetch === "function") {
    origFetch = win.fetch.bind(win)
    win.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const started = performance.now()
      const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase()
      const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.href : input.url
      const cleanUrl = sanitizeUrl(rawUrl)
      try {
        const res = await origFetch!(input, init)
        pushBounded(network, {
          id: seq++,
          method,
          url: cleanUrl,
          status: res.status,
          ok: res.ok,
          durationMs: Math.round(performance.now() - started),
          at: new Date().toISOString()
        })
        return res
      } catch (err) {
        pushBounded(network, {
          id: seq++,
          method,
          url: cleanUrl,
          status: 0,
          ok: false,
          durationMs: Math.round(performance.now() - started),
          at: new Date().toISOString()
        })
        throw err
      }
    }
  }

  if (win) {
    win.addEventListener("error", onWindowError)
    win.addEventListener("unhandledrejection", onRejection)
  }

  const measureOverflow = (): { overflowPx: number; clientWidth: number; scrollWidth: number; target: string } => {
    const targetEl = config.checkOverflowElement?.() ?? doc?.documentElement ?? null
    if (!targetEl) return { overflowPx: 0, clientWidth: 0, scrollWidth: 0, target: "none" }
    const clientWidth = targetEl.clientWidth
    const scrollWidth = targetEl.scrollWidth
    return {
      overflowPx: Math.max(0, scrollWidth - clientWidth),
      clientWidth,
      scrollWidth,
      target: targetEl.id || targetEl.tagName.toLowerCase()
    }
  }

  const evaluateInvariants = (): readonly ScoutInvariantResult[] => {
    const results: ScoutInvariantResult[] = []
    for (const inv of config.invariants ?? []) {
      const outcome = inv.check()
      results.push({
        id: inv.id,
        title: inv.title,
        severity: inv.severity,
        ...outcome
      })
    }

    const failedFetches = network.filter((n) => !n.ok)
    results.push({
      id: "zero_failed_fetches",
      title: "No failed API requests",
      severity: "high",
      ok: failedFetches.length === 0,
      expected: "0 HTTP >= 400 or network errors",
      actual: `${failedFetches.length} failed request(s)`,
      detail:
        failedFetches.length === 0
          ? "All observed fetch requests succeeded."
          : failedFetches.map((f) => `${f.method} ${f.url} -> ${f.status}`).join("; ")
    })

    const overflow = measureOverflow()
    results.push({
      id: "no_horizontal_overflow",
      title: "No horizontal layout overflow",
      severity: "medium",
      ok: overflow.overflowPx <= 1,
      expected: "scrollWidth <= clientWidth",
      actual: `overflow ${overflow.overflowPx}px (${overflow.scrollWidth}px vs ${overflow.clientWidth}px on #${overflow.target})`,
      detail:
        overflow.overflowPx <= 1
          ? "Preview frame fits cleanly within its viewport."
          : `Element #${overflow.target} overflows horizontally by ${overflow.overflowPx}px.`
    })

    return results
  }

  const actionMap = new Map<string, ScoutAction>()
  for (const act of config.actions ?? []) {
    actionMap.set(act.name, act)
  }

  const rawTools: readonly WebMcpToolDefinition[] = [
    {
      name: "diag_health",
      description: "Read console errors, unhandled rejections, failed fetch traces, and layout overflow on this preview.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => {
        const failedFetches = network.filter((n) => !n.ok)
        const overflow = measureOverflow()
        return {
          app: config.appName,
          previewRef: config.previewRef ?? "local-preview",
          gitSha: config.gitSha ?? "HEAD",
          url: win ? sanitizeUrl(win.location.href) : "/",
          viewport: win ? { width: win.innerWidth, height: win.innerHeight } : { width: 0, height: 0 },
          consoleErrors: [...errors],
          failedFetches,
          totalFetches: network.length,
          overflow
        }
      }
    },
    {
      name: "diag_state",
      description: "Read the live redacted frontend state snapshot (secrets and auth tokens are stripped automatically).",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => ({
        app: config.appName,
        capturedAt: new Date().toISOString(),
        state: redactSecrets(config.getState())
      })
    },
    {
      name: "diag_invariants",
      description: "Evaluate all registered runtime invariants, network health, and layout overflow checks.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => {
        const checks = evaluateInvariants()
        const failing = checks.filter((c) => !c.ok)
        return {
          ok: failing.length === 0,
          passed: checks.length - failing.length,
          failed: failing.length,
          checks
        }
      }
    },
    {
      name: "diag_action",
      description: `Run one app-registered safe diagnostic action: ${[...actionMap.keys()].join(", ") || "none"}.`,
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", enum: [...actionMap.keys()] },
          params: { type: "object" }
        },
        required: ["name"]
      },
      execute: async (input) => {
        const name = typeof input.name === "string" ? input.name : ""
        const action = actionMap.get(name)
        if (!action) {
          return {
            ok: false,
            error: `Unknown action "${name}". Allowed actions: ${[...actionMap.keys()].join(", ")}`
          }
        }
        const params =
          input.params && typeof input.params === "object"
            ? (input.params as Record<string, unknown>)
            : {}
        const result = await action.run(params)
        return {
          ok: true,
          action: name,
          result: redactSecrets(result)
        }
      }
    },
    {
      name: "diag_repro_ticket",
      description: "Build a deterministic bug ticket with failing invariants, redacted state diff, and network traces.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => {
        const checks = evaluateInvariants()
        const failing = checks.filter((c) => !c.ok)
        const failedFetches = network.filter((n) => !n.ok)
        const title =
          failing.length === 0
            ? `[${config.appName}] Preview checks green (${checks.length}/${checks.length})`
            : `[${config.appName}] ${failing.length} invariant failure(s) on ${config.previewRef ?? "preview"}`
        const lines = [
          `## ${title}`,
          `- Preview: ${config.previewRef ?? "local"} (${config.gitSha ?? "HEAD"})`,
          `- Captured: ${new Date().toISOString()}`,
          "",
          "### Failing invariants",
          ...(failing.length === 0
            ? ["- None"]
            : failing.map((f) => `- **${f.id}** (${f.severity}): expected ${f.expected}; got ${f.actual}. ${f.detail}`)),
          "",
          "### Failed network calls",
          ...(failedFetches.length === 0
            ? ["- None"]
            : failedFetches.map((n) => `- \`${n.method} ${n.url}\` -> HTTP ${n.status} (${n.durationMs}ms)`)),
          "",
          "### Console errors",
          ...(errors.length === 0 ? ["- None"] : errors.map((e) => `- [${e.kind}] ${e.message}`))
        ]
        return {
          title,
          failingCount: failing.length,
          failingIds: failing.map((f) => f.id),
          markdown: lines.join("\n"),
          stateSnapshot: redactSecrets(config.getState())
        }
      }
    }
  ]

  const toolMap = new Map<string, WebMcpToolDefinition>()

  const callTool = async (name: string, input: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const tool = toolMap.get(name)
    const started = performance.now()
    if (!tool) {
      return { error: `Unknown WebMCP tool "${name}"` }
    }
    const output = await tool.execute(input)
    const entry: ScoutToolCallLog = {
      id: seq++,
      tool: name,
      input,
      output,
      durationMs: Math.max(1, Math.round(performance.now() - started)),
      at: new Date().toISOString()
    }
    pushBounded(callLogs, entry, 80)
    config.onToolCall?.(entry)
    return output
  }

  for (const t of rawTools) {
    toolMap.set(t.name, t)
  }

  const mountedHosts: string[] = []
  const registerOnHost = (label: string, host: ModelContextHost | undefined) => {
    if (!host || typeof host.registerTool !== "function") return
    for (const t of rawTools) {
      host.registerTool({
        ...t,
        execute: (input) => callTool(t.name, input)
      })
    }
    mountedHosts.push(label)
  }

  if (doc) {
    registerOnHost("document.modelContext", (doc as unknown as { modelContext?: ModelContextHost }).modelContext)
  }
  if (typeof navigator !== "undefined") {
    registerOnHost("navigator.modelContext", (navigator as unknown as { modelContext?: ModelContextHost }).modelContext)
  }

  const handle: ScoutHandle = {
    active: true,
    mountedHosts,
    listTools: () =>
      rawTools.map(({ name, description, inputSchema }) => ({
        name,
        description,
        inputSchema
      })),
    callTool,
    getRecentCalls: () => [...callLogs],
    clearTelemetry: () => {
      errors.length = 0
      network.length = 0
      callLogs.length = 0
    },
    dispose: () => {
      console.error = origConsoleError
      if (win && origFetch) win.fetch = origFetch
      if (win) {
        win.removeEventListener("error", onWindowError)
        win.removeEventListener("unhandledrejection", onRejection)
      }
    }
  }

  if (win) {
    ;(win as unknown as { __SCOUT__?: ScoutHandle }).__SCOUT__ = handle
    mountedHosts.push("window.__SCOUT__")
  }

  return handle
}
