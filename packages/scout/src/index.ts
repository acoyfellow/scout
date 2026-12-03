export type ScoutSeverity = "critical" | "high" | "medium" | "low"

export type ScoutInvariantResult = {
  readonly id: string
  readonly title: string
  readonly severity: ScoutSeverity
  readonly ok: boolean
  readonly expected: string
  readonly actual: string
  readonly detail: string
}

export type ScoutInvariantDef = {
  readonly id: string
  readonly title: string
  readonly severity: ScoutSeverity
  readonly check: () => Omit<ScoutInvariantResult, "id" | "title" | "severity">
}

export type ScoutActionDef = {
  readonly name: string
  readonly description: string
  readonly examples?: readonly Record<string, unknown>[]
  readonly run: (input: Record<string, unknown>) => unknown | Promise<unknown>
}

export type ScoutFaultRule = {
  readonly id: string
  readonly match: string
  readonly status?: number
  readonly delayMs?: number
  readonly body?: Record<string, unknown>
  readonly once?: boolean
  readonly networkError?: boolean
}

export type ScoutNetworkEvent = {
  readonly id: number
  readonly method: string
  readonly url: string
  readonly status: number
  readonly ok: boolean
  readonly durationMs: number
  readonly faultId: string | null
  readonly error?: string
  readonly timestamp: string
}

export type ScoutErrorEvent = {
  readonly id: number
  readonly source: "console" | "window" | "rejection"
  readonly message: string
  readonly timestamp: string
}

export type ScoutToolCallLog = {
  readonly id: number
  readonly tool: string
  readonly input: Record<string, unknown>
  readonly output: Record<string, unknown>
  readonly durationMs: number
  readonly timestamp: string
}

export type ScoutToolSpec = {
  readonly name: string
  readonly description: string
  readonly inputSchema: Record<string, unknown>
  readonly execute: (input: Record<string, unknown>) => Promise<Record<string, unknown>>
}

export type ScoutOptions = {
  readonly appName: string
  readonly previewRef: string
  readonly gitSha?: string
  readonly enabled?: boolean
  readonly exposeGlobal?: boolean
  readonly getState: () => Record<string, unknown>
  readonly invariants?: readonly ScoutInvariantDef[]
  readonly actions?: readonly ScoutActionDef[]
  readonly reset?: () => unknown | Promise<unknown>
  readonly checkOverflowElement?: () => HTMLElement | null
  readonly onToolCall?: (log: ScoutToolCallLog) => void
}

export type ScoutHandle = {
  readonly enabled: boolean
  readonly mountedHosts: readonly string[]
  readonly tools: readonly ScoutToolSpec[]
  readonly callTool: (name: string, input?: Record<string, unknown>) => Promise<Record<string, unknown>>
  readonly clearTelemetry: () => void
  readonly clearFaults: () => void
  readonly dispose: () => void
}

const SECRET_KEY_PATTERN = /(token|secret|cookie|password|passwd|auth|apikey|api_key|session|jwt|bearer|credit|ssn)/i

const PREVIEW_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\.0\.0\.1$/,
  /^::1$/,
  /\.pages\.dev$/i,
  /\.workers\.dev$/i,
  /^preview\./i,
  /^pr-\d+/i,
  /\.preview\./i
]

export const isPreviewEnvironment = (hostname: string, search = ""): boolean => {
  if (search.includes("scout=1")) return true
  return PREVIEW_HOST_PATTERNS.some((pattern) => pattern.test(hostname))
}

export const redactSecrets = <T>(value: T): T => {
  if (value === null || value === undefined) return value
  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item)) as unknown as T
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEY_PATTERN.test(key)) {
        out[key] = "[REDACTED]"
      } else {
        out[key] = redactSecrets(val)
      }
    }
    return out as T
  }
  return value
}

const redactUrl = (raw: string): string => {
  try {
    const parsed = new URL(raw, "http://preview.local")
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (SECRET_KEY_PATTERN.test(key)) {
        parsed.searchParams.set(key, "REDACTED")
      }
    }
    return `${parsed.pathname}${parsed.search}`
  } catch {
    return raw
  }
}

const stableStringify = (value: unknown): string => {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b))
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`
}

export const hashState = (value: unknown): string => {
  const str = stableStringify(value)
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0).toString(16).padStart(8, "0")
}

type ModelContextLike = {
  provideContext?: (ctx: { tools: ReadonlyArray<Record<string, unknown>> }) => void
  registerTool?: (tool: Record<string, unknown>) => void
}

declare global {
  interface Window {
    __SCOUT__?: {
      readonly appName: string
      readonly previewRef: string
      readonly tools: readonly string[]
      readonly callTool: (name: string, input?: Record<string, unknown>) => Promise<Record<string, unknown>>
    }
  }
}

export const mountScoutDiagnostics = (options: ScoutOptions): ScoutHandle => {
  const hasWindow = typeof window !== "undefined"
  const hostname = hasWindow ? window.location.hostname : "localhost"
  const search = hasWindow ? window.location.search : ""
  const enabled = options.enabled ?? isPreviewEnvironment(hostname, search)

  if (!enabled) {
    return {
      enabled: false,
      mountedHosts: [],
      tools: [],
      callTool: async () => ({ error: "scout_disabled_outside_preview" }),
      clearTelemetry: () => {},
      clearFaults: () => {},
      dispose: () => {}
    }
  }

  let seq = 0
  let logSeq = 0
  const errors: ScoutErrorEvent[] = []
  const network: ScoutNetworkEvent[] = []
  const faults: ScoutFaultRule[] = []
  const cleanups: Array<() => void> = []

  const pushError = (source: ScoutErrorEvent["source"], message: string) => {
    errors.push({
      id: ++seq,
      source,
      message: message.slice(0, 400),
      timestamp: new Date().toISOString()
    })
    if (errors.length > 40) errors.shift()
  }

  const pushNetwork = (ev: Omit<ScoutNetworkEvent, "id" | "timestamp">) => {
    network.push({
      ...ev,
      id: ++seq,
      timestamp: new Date().toISOString()
    })
    if (network.length > 50) network.shift()
  }

  if (hasWindow) {
    const origError = console.error.bind(console)
    console.error = (...args: unknown[]) => {
      pushError(
        "console",
        args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ")
      )
      origError(...args)
    }
    cleanups.push(() => {
      console.error = origError
    })

    const onWindowError = (event: ErrorEvent) => {
      pushError("window", event.message || "Unhandled window error")
    }
    const onRejection = (event: PromiseRejectionEvent) => {
      pushError("rejection", String(event.reason ?? "Unhandled promise rejection"))
    }
    window.addEventListener("error", onWindowError)
    window.addEventListener("unhandledrejection", onRejection)
    cleanups.push(() => {
      window.removeEventListener("error", onWindowError)
      window.removeEventListener("unhandledrejection", onRejection)
    })

    if (typeof window.fetch === "function") {
      const origFetch = window.fetch.bind(window)
      window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const started = performance.now()
        const method = (init?.method ?? "GET").toUpperCase()
        const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url
        const safeUrl = redactUrl(rawUrl)

        const faultIdx = faults.findIndex((rule) => safeUrl.includes(rule.match) || rawUrl.includes(rule.match))
        const activeFault = faultIdx >= 0 ? faults[faultIdx] : undefined
        if (activeFault && activeFault.once) {
          faults.splice(faultIdx, 1)
        }

        if (activeFault?.delayMs && activeFault.delayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, activeFault.delayMs))
        }

        if (activeFault?.networkError) {
          pushNetwork({
            method,
            url: safeUrl,
            status: 0,
            ok: false,
            durationMs: Math.round(performance.now() - started),
            faultId: activeFault.id,
            error: "Injected network error"
          })
          throw new Error(`Injected network error (${activeFault.id})`)
        }

        if (activeFault?.status && activeFault.status >= 400) {
          const payload = activeFault.body ?? {
            error: `injected_fault_${activeFault.status}`,
            faultId: activeFault.id
          }
          const synthetic = new Response(JSON.stringify(payload), {
            status: activeFault.status,
            headers: { "Content-Type": "application/json" }
          })
          pushNetwork({
            method,
            url: safeUrl,
            status: synthetic.status,
            ok: false,
            durationMs: Math.round(performance.now() - started),
            faultId: activeFault.id
          })
          return synthetic
        }

        try {
          const res = await origFetch(input, init)
          pushNetwork({
            method,
            url: safeUrl,
            status: res.status,
            ok: res.ok,
            durationMs: Math.round(performance.now() - started),
            faultId: activeFault?.id ?? null
          })
          return res
        } catch (err) {
          pushNetwork({
            method,
            url: safeUrl,
            status: 0,
            ok: false,
            durationMs: Math.round(performance.now() - started),
            faultId: activeFault?.id ?? null,
            error: err instanceof Error ? err.message : String(err)
          })
          throw err
        }
      }
      cleanups.push(() => {
        window.fetch = origFetch
      })
    }
  }

  const measureOverflow = (): { overflowPx: number; target: string } => {
    if (typeof document === "undefined") return { overflowPx: 0, target: "none" }
    const customEl = options.checkOverflowElement?.()
    if (customEl) {
      const diff = Math.max(0, Math.round(customEl.scrollWidth - customEl.clientWidth))
      return { overflowPx: diff, target: customEl.id ? `#${customEl.id}` : customEl.tagName.toLowerCase() }
    }
    const docEl = document.documentElement
    const diff = Math.max(0, Math.round(docEl.scrollWidth - window.innerWidth))
    return { overflowPx: diff, target: "document" }
  }

  const evaluateInvariants = (): ScoutInvariantResult[] => {
    const results: ScoutInvariantResult[] = []
    for (const def of options.invariants ?? []) {
      const res = def.check()
      results.push({
        id: def.id,
        title: def.title,
        severity: def.severity,
        ...res
      })
    }

    const failedFetches = network.filter((n) => !n.ok)
    results.push({
      id: "zero_failed_fetches",
      title: "No failed or swallowed HTTP requests",
      severity: "high",
      ok: failedFetches.length === 0,
      expected: "0 failed requests (status >= 400 or network error)",
      actual: `${failedFetches.length} failed request(s)`,
      detail:
        failedFetches.length === 0
          ? "All observed fetch requests returned 2xx."
          : failedFetches
              .map((f) => `${f.method} ${f.url} -> ${f.status || "ERR"}${f.faultId ? ` [fault:${f.faultId}]` : ""}`)
              .join("; ")
    })

    const overflow = measureOverflow()
    results.push({
      id: "no_horizontal_overflow",
      title: "Zero horizontal layout overflow",
      severity: "medium",
      ok: overflow.overflowPx <= 2,
      expected: "scrollWidth <= clientWidth (+2px tolerance)",
      actual: `${overflow.overflowPx}px overflow on ${overflow.target}`,
      detail:
        overflow.overflowPx <= 2
          ? "Viewport and container fit cleanly."
          : `Element ${overflow.target} overflows horizontally by ${overflow.overflowPx}px.`
    })

    return results
  }

  const getRedactedState = () => {
    const state = redactSecrets(options.getState())
    return { state, stateHash: hashState(state) }
  }

  const rawTools: ScoutToolSpec[] = [
    {
      name: "diag_health",
      description: "Return runtime console errors, failed fetch requests, active faults, and layout overflow.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => {
        const failedFetches = network.filter((n) => !n.ok)
        const overflow = measureOverflow()
        return {
          appName: options.appName,
          previewRef: options.previewRef,
          gitSha: options.gitSha ?? "local",
          errorCount: errors.length,
          failedFetchCount: failedFetches.length,
          activeFaultCount: faults.length,
          overflowPx: overflow.overflowPx,
          overflowTarget: overflow.target,
          errors: errors.slice(-10),
          failedFetches: failedFetches.slice(-10),
          recentFetches: network.slice(-10),
          activeFaults: [...faults]
        }
      }
    },
    {
      name: "diag_state",
      description: "Return redacted live frontend state snapshot and canonical stateHash.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => {
        const { state, stateHash } = getRedactedState()
        return {
          appName: options.appName,
          previewRef: options.previewRef,
          redacted: true,
          stateHash,
          state
        }
      }
    },
    {
      name: "diag_invariants",
      description: "Run all registered runtime invariants plus built-in network and overflow checks.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => {
        const checks = evaluateInvariants()
        const failing = checks.filter((c) => !c.ok)
        const { stateHash } = getRedactedState()
        return {
          appName: options.appName,
          previewRef: options.previewRef,
          stateHash,
          ok: failing.length === 0,
          passedCount: checks.length - failing.length,
          failingCount: failing.length,
          failingIds: failing.map((f) => f.id),
          checks
        }
      }
    },
    {
      name: "diag_actions",
      description: "List all registered semantic actions and candidate inputs for autonomous exploration.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => ({
        appName: options.appName,
        previewRef: options.previewRef,
        supportsReset: Boolean(options.reset),
        actions: (options.actions ?? []).map((a) => ({
          name: a.name,
          description: a.description,
          examples: a.examples ?? [{}]
        }))
      })
    },
    {
      name: "diag_action",
      description: "Run a registered semantic diagnostic action on the live preview.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string" },
          params: { type: "object" }
        },
        required: ["name"]
      },
      execute: async (input) => {
        const actionName = String(input.name ?? "")
        if (actionName === "__reset__" && options.reset) {
          errors.length = 0
          network.length = 0
          faults.length = 0
          await options.reset()
          const { stateHash } = getRedactedState()
          return { action: "__reset__", ok: true, stateHash }
        }
        const params =
          input.params && typeof input.params === "object"
            ? (input.params as Record<string, unknown>)
            : {}
        const action = (options.actions ?? []).find((a) => a.name === actionName)
        if (!action) {
          return {
            ok: false,
            error: "unknown_action",
            available: (options.actions ?? []).map((a) => a.name)
          }
        }
        const result = await action.run(params)
        const { stateHash } = getRedactedState()
        return {
          action: action.name,
          ok: true,
          stateHash,
          result: redactSecrets(result)
        }
      }
    },
    {
      name: "diag_fault",
      description: "Inject or clear deterministic fetch faults (status, delayMs, once, networkError) for chaos hunting.",
      inputSchema: {
        type: "object",
        properties: {
          clear: { type: "boolean" },
          id: { type: "string" },
          match: { type: "string" },
          status: { type: "number" },
          delayMs: { type: "number" },
          once: { type: "boolean" },
          networkError: { type: "boolean" }
        }
      },
      execute: async (input) => {
        if (input.clear === true) {
          faults.length = 0
          return { ok: true, activeFaults: [] }
        }
        const match = typeof input.match === "string" ? input.match : ""
        if (!match) {
          return { ok: true, activeFaults: [...faults] }
        }
        const rule: ScoutFaultRule = {
          id: typeof input.id === "string" && input.id ? input.id : `fault_${++seq}`,
          match,
          ...(typeof input.status === "number" ? { status: input.status } : {}),
          ...(typeof input.delayMs === "number" ? { delayMs: input.delayMs } : {}),
          ...(typeof input.once === "boolean" ? { once: input.once } : {}),
          ...(typeof input.networkError === "boolean" ? { networkError: input.networkError } : {})
        }
        faults.push(rule)
        return { ok: true, added: rule, activeFaults: [...faults] }
      }
    },
    {
      name: "diag_repro_ticket",
      description: "Generate a deterministic Markdown bug report with failing invariants, traces, and redacted state.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: async () => {
        const checks = evaluateInvariants()
        const failing = checks.filter((c) => !c.ok)
        const failedFetches = network.filter((n) => !n.ok)
        const { state, stateHash } = getRedactedState()
        const now = new Date().toISOString()

        const lines = [
          `## [${options.appName}] ${failing.length} invariant failure(s) on ${options.previewRef}`,
          `- Preview: \`${options.previewRef}\` (${options.gitSha ?? "local"})`,
          `- State hash: \`${stateHash}\``,
          `- Captured: ${now}`,
          "",
          "### Failing invariants",
          ...(failing.length === 0
            ? ["- None — all invariants pass."]
            : failing.map(
                (f) => `- **${f.id}** (${f.severity}): expected ${f.expected}; got ${f.actual}. ${f.detail}`
              )),
          "",
          "### Failed network calls",
          ...(failedFetches.length === 0
            ? ["- None"]
            : failedFetches.map((n) => `- \`${n.method} ${n.url}\` -> HTTP ${n.status || "ERR"} (${n.durationMs}ms)`)),
          "",
          "### Redacted state snapshot",
          "```json",
          JSON.stringify(state, null, 2),
          "```"
        ]

        return {
          title: `[${options.appName}] ${failing.length} invariant failure(s) on ${options.previewRef}`,
          failingCount: failing.length,
          failingIds: failing.map((f) => f.id),
          stateHash,
          markdown: lines.join("\n"),
          stateSnapshot: state
        }
      }
    }
  ]

  const callTool = async (name: string, input: Record<string, unknown> = {}): Promise<Record<string, unknown>> => {
    const tool = rawTools.find((t) => t.name === name)
    if (!tool) return { error: "unknown_tool", tool: name }
    const started = performance.now()
    const output = await tool.execute(input)
    const durationMs = Math.max(1, Math.round(performance.now() - started))
    options.onToolCall?.({
      id: ++logSeq,
      tool: name,
      input,
      output,
      durationMs,
      timestamp: new Date().toISOString()
    })
    return output
  }

  const mountedHosts: string[] = []
  const registerOnHost = (label: string, host: ModelContextLike | undefined) => {
    if (!host) return
    const descriptors = rawTools.map((t) => ({
      name: t.name,
      description: t.description,
      inputSchema: t.inputSchema,
      execute: (args: Record<string, unknown>) => callTool(t.name, args ?? {})
    }))
    try {
      if (typeof host.provideContext === "function") {
        host.provideContext({ tools: descriptors })
        mountedHosts.push(label)
      } else if (typeof host.registerTool === "function") {
        for (const desc of descriptors) host.registerTool(desc)
        mountedHosts.push(label)
      }
    } catch {}
  }

  if (options.exposeGlobal !== false) {
    if (typeof document !== "undefined") {
      registerOnHost("document.modelContext", (document as unknown as { modelContext?: ModelContextLike }).modelContext)
    }
    if (typeof navigator !== "undefined") {
      registerOnHost("navigator.modelContext", (navigator as unknown as { modelContext?: ModelContextLike }).modelContext)
    }
  }
  if (hasWindow && options.exposeGlobal !== false) {
    const previousScout = window.__SCOUT__
    const nextScout = {
      appName: options.appName,
      previewRef: options.previewRef,
      tools: rawTools.map((t) => t.name),
      callTool
    }
    window.__SCOUT__ = nextScout
    mountedHosts.push("window.__SCOUT__")
    cleanups.push(() => {
      if (window.__SCOUT__ === nextScout) {
        if (previousScout) {
          window.__SCOUT__ = previousScout
        } else {
          delete window.__SCOUT__
        }
      }
    })
  }

  return {
    enabled: true,
    mountedHosts,
    tools: rawTools,
    callTool,
    clearTelemetry: () => {
      errors.length = 0
      network.length = 0
    },
    clearFaults: () => {
      faults.length = 0
    },
    dispose: () => {
      for (const fn of cleanups) fn()
    }
  }
}
