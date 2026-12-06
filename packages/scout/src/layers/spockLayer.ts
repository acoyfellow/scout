import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

const findSpockBinary = (): string | null => {
  const candidates = [process.env.SCOUT_SPOCK_BIN, "spock", `${process.env.HOME ?? ""}/.local/bin/spock`]
  for (const bin of candidates) {
    if (!bin) continue
    try {
      execFileSync(bin, ["--version"], { stdio: "ignore", timeout: 3000 })
      return bin
    } catch {}
  }
  return null
}

const runSpockCmd = (bin: string, args: readonly string[], stdinText?: string): { code: number; json: any } => {
  try {
    const out = execFileSync(bin, [...args], {
      input: stdinText,
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 15000
    })
    return { code: 0, json: JSON.parse(out.trim().split("\n")[0] ?? "{}") }
  } catch (err: any) {
    const raw = String(err?.stdout ?? "").trim()
    let parsed: any = null
    for (const line of raw.split("\n")) {
      if (line.trim().startsWith("{")) {
        try {
          parsed = JSON.parse(line)
          break
        } catch {}
      }
    }
    return { code: Number(err?.status ?? 150), json: parsed }
  }
}

export const spockLayer: ScoutLayer = {
  id: "spec:spock",
  kind: "bug",
  needs: ["dom"],
  run: async (ctx) => {
    const findings: ScoutFinding[] = []
    if (!ctx.spockSpec || !existsSync(ctx.spockSpec)) return findings

    const bin = findSpockBinary()
    if (!bin) return findings

    const checkArgs = ["check", ctx.spockSpec, "--json"]
    if (ctx.spockModel) checkArgs.push("--model", ctx.spockModel)
    const checkRes = runSpockCmd(bin, checkArgs)
    if (checkRes.code !== 0 && checkRes.json?.outcome?.kind && checkRes.json.outcome.kind !== "ok") {
      findings.push({
        id: makeFindingId("spec:spock", `spec-check:${checkRes.json.outcome.kind}`),
        layer: "spec:spock",
        kind: "bug",
        severity: "critical",
        confidence: 1.0,
        impactScore: severityWeight("critical") + 30,
        title: `Spock spec check failed (${checkRes.json.outcome.kind}): ${path.basename(ctx.spockSpec)}`,
        attribution: ctx.spockSpec,
        detail: checkRes.json.outcome.message ?? JSON.stringify(checkRes.json.outcome),
        verifySpec: {
          url: ctx.url,
          layer: "spec:spock",
          checkId: `spec-check:${checkRes.json.outcome.kind}`
        }
      })
      return findings
    }

    let projectState: ((raw: Record<string, unknown>) => Record<string, unknown>) | null = null
    let projectAction: ((name: string, params: Record<string, unknown>) => string | null) | null = null
    if (ctx.spockMap && existsSync(ctx.spockMap)) {
      const mod = await import(pathToFileURL(path.resolve(ctx.spockMap)).href)
      projectState = mod.projectState ?? mod.default ?? null
      projectAction = mod.projectAction ?? null
    }

    const extractState = (raw: Record<string, unknown>): Record<string, unknown> => {
      const inner = (raw.state && typeof raw.state === "object" ? raw.state : raw) as Record<string, unknown>
      return projectState ? projectState(inner) : inner
    }

    const traceLines: string[] = []
    await ctx.callTool("diag_action", { name: "__reset__" }).catch(() => {})
    const initRaw = await ctx.callTool("diag_state", {}).catch(() => ({}))
    traceLines.push(JSON.stringify({ state: extractState(initRaw) }))

    for (const a of ctx.discoveredActions.slice(0, 6)) {
      const params = a.examples?.[0] ?? {}
      const mappedAction = projectAction ? projectAction(a.name, params) : a.name
      if (projectAction && mappedAction === null) continue
      await ctx.callTool("diag_action", { name: a.name, params }).catch(() => {})
      const nextRaw = await ctx.callTool("diag_state", {}).catch(() => ({}))
      traceLines.push(
        JSON.stringify({
          ...(mappedAction ? { action: mappedAction } : {}),
          state: extractState(nextRaw)
        })
      )
    }

    const traceArgs = ["trace", ctx.spockSpec, "-", "--json"]
    if (ctx.spockModel) traceArgs.push("--model", ctx.spockModel)
    const traceRes = runSpockCmd(bin, traceArgs, traceLines.join("\n") + "\n")
    const outcome = traceRes.json?.outcome

    if (outcome && outcome.kind !== "matches") {
      const firstMiss = outcome.misses?.[0]?.why
      const diffs = Array.isArray(firstMiss?.differences)
        ? firstMiss.differences
            .map((d: { path: string; seen: unknown; spec: unknown }) =>
              `${d.path}: live=${JSON.stringify(d.seen)} vs spec=${JSON.stringify(d.spec)}`
            )
            .join("; ")
        : ""
      const actionName = firstMiss?.step?.action ?? `line ${outcome.line ?? "?"}`
      findings.push({
        id: makeFindingId("spec:spock", `trace-diverge:${outcome.kind}:${actionName}`),
        layer: "spec:spock",
        kind: "bug",
        severity: "critical",
        confidence: 0.99,
        impactScore: severityWeight("critical") + 28,
        title: `Live runtime diverged from Spock spec at step ${outcome.line ?? "?"} (${actionName})`,
        attribution: `${path.basename(ctx.spockSpec)} -> ${actionName}`,
        detail: diffs || outcome.message || JSON.stringify(outcome),
        repro: traceLines.slice(0, Number(outcome.line ?? traceLines.length)),
        fixHint: `Align implementation with ${path.basename(ctx.spockSpec)} (${diffs || outcome.kind}).`,
        verifySpec: {
          url: ctx.url,
          layer: "spec:spock",
          checkId: `trace-diverge:${outcome.kind}:${actionName}`
        }
      })
    }

    return findings
  }
}
