#!/usr/bin/env node
import { copyFileSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { defaultHuntPlan, runCoverageHunt, runDifferentialOracle } from "../packages/scout/src/hunter.ts"
import {
  CHECKOUT_CONFORMANCE_PLAN,
  CHECKOUT_TLA_SPEC,
  runConformanceHunt,
  runSpecGuidedChaos
} from "../packages/scout/src/everystate.ts"

const args = process.argv.slice(2)
const cmd = args[0]

const usage = () => {
  console.log(`scout — autonomous WebMCP bug hunter, differential PR oracle & TLA+ conformance driver

Usage:
  scout hunt <preview-url> [--header "Name: Value"] [--auto] [--record out.webm] [--json]
  scout diff <baseline-url> <candidate-url> [--header "Name: Value"] [--auto] [--record out.webm] [--json]
  scout conform <preview-url> [--spec File.tla] [--config File.cfg] [--header "Name: Value"] [--record out.webm] [--json]

Examples:
  scout hunt https://scout.customer0.dev/
  scout diff "https://scout.customer0.dev/?mode=clean" "https://scout.customer0.dev/"
  scout conform "https://scout.customer0.dev/?mode=clean"
  scout conform "https://scout.customer0.dev/"
  scout hunt https://pr-42.preview.example.com --header "cf-access-token: $TOKEN" --auto`)
}

if (!cmd || cmd === "-h" || cmd === "--help") {
  usage()
  process.exit(0)
}

const jsonMode = args.includes("--json")
const autoMode = args.includes("--auto")
const extraHeaders = {}
let specFile = null
let configFile = null
let recordFile = null
const positional = []

for (let i = 0; i < args.length; i++) {
  const arg = args[i]
  if (arg === "--header" || arg === "-H") {
    const raw = args[++i] ?? ""
    const colon = raw.indexOf(":")
    if (colon > 0) {
      extraHeaders[raw.slice(0, colon).trim()] = raw.slice(colon + 1).trim()
    }
    continue
  }
  if (arg === "--spec") {
    specFile = args[++i] ?? null
    continue
  }
  if (arg === "--config") {
    configFile = args[++i] ?? null
    continue
  }
  if (arg === "--record") {
    recordFile = args[++i] ?? null
    continue
  }
  if (arg.startsWith("-")) continue
  positional.push(arg)
}

const loadPlaywright = async () => {
  const pwPath = process.env.SCOUT_PLAYWRIGHT_PATH ?? "playwright"
  const mod = await import(pwPath)
  return mod.default ?? mod
}

const buildDiscoveredPlan = async (callTool) => {
  const res = await callTool("diag_actions", {})
  const actions = Array.isArray(res.actions) ? res.actions : []
  const steps = []
  for (const a of actions) {
    const examples = Array.isArray(a.examples) && a.examples.length > 0 ? a.examples : [{}]
    for (const ex of examples.slice(0, 2)) {
      const label =
        Object.keys(ex).length > 0
          ? `${a.name}(${Object.values(ex).join(",")})`
          : a.name
      steps.push({ kind: "action", name: a.name, params: ex, label })
    }
  }
  return steps
}

const openScoutPage = async (browser, url, recordOut = null) => {
  const recDir = recordOut ? path.join(os.tmpdir(), `scout-rec-${Date.now()}-${Math.random().toString(16).slice(2)}`) : null
  if (recDir) mkdirSync(recDir, { recursive: true })
  const context = await browser.newContext({
    viewport: { width: 1280, height: 840 },
    extraHTTPHeaders: extraHeaders,
    ...(recDir ? { recordVideo: { dir: recDir, size: { width: 1280, height: 840 } } } : {})
  })
  const page = await context.newPage()
  const waitScoutReady = async () => {
    await page.waitForFunction(() => Boolean(window.__SCOUT__ && typeof window.__SCOUT__.callTool === "function"), {
      timeout: 12000
    })
  }
  await page.goto(url, { waitUntil: "networkidle" })
  await waitScoutReady()
  const callTool = async (name, input = {}) => {
    try {
      const res = await page.evaluate(
        async ({ toolName, toolInput }) => window.__SCOUT__.callTool(toolName, toolInput),
        { toolName: name, toolInput: input }
      )
      if (name === "diag_action" && input?.name === "navigate") {
        await page.waitForLoadState("networkidle").catch(() => {})
        await waitScoutReady()
      }
      return res
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (msg.includes("Execution context was destroyed") || msg.includes("navigation")) {
        await page.waitForLoadState("networkidle").catch(() => {})
        await waitScoutReady()
        if (name === "diag_action") return { navigated: true, url: page.url() }
        return page.evaluate(
          async ({ toolName, toolInput }) => window.__SCOUT__.callTool(toolName, toolInput),
          { toolName: name, toolInput: input }
        )
      }
      throw err
    }
  }
  const finish = async () => {
    const video = recordOut ? page.video() : null
    await context.close()
    if (video && recordOut) {
      const rawPath = await video.path()
      mkdirSync(path.dirname(path.resolve(recordOut)), { recursive: true })
      copyFileSync(rawPath, recordOut)
      if (recDir) rmSync(recDir, { recursive: true, force: true })
    }
  }
  return { context, page, callTool, finish }
}

const { chromium } = await loadPlaywright()
const browser = await chromium.launch()

try {
  if (cmd === "hunt") {
    const url = positional[1]
    if (!url) {
      usage()
      process.exit(2)
    }
    const session = await openScoutPage(browser, url, recordFile)
    const { callTool } = session
    const actionsInfo = await callTool("diag_actions", {})
    const actionNames = new Set((actionsInfo.actions ?? []).map((a) => a.name))
    const hasCheckoutSuite =
      !autoMode &&
      actionNames.has("apply_coupon") &&
      actionNames.has("select_filter") &&
      actionNames.has("submit_checkout")
    const steps = hasCheckoutSuite ? defaultHuntPlan() : await buildDiscoveredPlan(callTool)
    const report = await runCoverageHunt(callTool, { steps })
    await session.finish()

    if (jsonMode) {
      console.log(JSON.stringify(report, null, 2))
    } else {
      console.log(`\nscout hunt  ${url}`)
      console.log(
        `  states: ${report.uniqueStates}  transitions: ${report.stepsExecuted}  faults: ${report.faultsInjected}  time: ${report.durationMs}ms\n`
      )
      if (report.findings.length === 0) {
        console.log("  PASS — 0 invariant failures.")
      } else {
        console.log(`  FAIL — ${report.findings.length} unique invariant failure(s) shrunk:\n`)
        for (const f of report.findings) {
          console.log(
            `  • [${f.severity.toUpperCase()}] ${f.invariantId}  (${f.rawStepCount} steps -> ${f.shrunkStepCount} minimal, ${f.shrinkAttempts} shrink replays)`
          )
          console.log(`    ${f.detail}`)
          console.log(`    repro: ${f.minimalSteps.map((s) => s.label).join(" -> ")}\n`)
        }
      }
    }
    process.exitCode = report.findings.length > 0 ? 1 : 0
  } else if (cmd === "diff") {
    const baseUrl = positional[1]
    const candUrl = positional[2]
    if (!baseUrl || !candUrl) {
      usage()
      process.exit(2)
    }
    const [base, cand] = await Promise.all([
      openScoutPage(browser, baseUrl),
      openScoutPage(browser, candUrl)
    ])
    const actionsInfo = await cand.callTool("diag_actions", {})
    const actionNames = new Set((actionsInfo.actions ?? []).map((a) => a.name))
    const hasCheckoutSuite =
      !autoMode &&
      actionNames.has("apply_coupon") &&
      actionNames.has("select_filter") &&
      actionNames.has("submit_checkout")
    const diffPlan = hasCheckoutSuite
      ? defaultHuntPlan().filter((s) => s.kind !== "fault")
      : await buildDiscoveredPlan(cand.callTool)
    const report = await runDifferentialOracle(base.callTool, cand.callTool, diffPlan)

    if (jsonMode) {
      console.log(JSON.stringify(report, null, 2))
    } else {
      console.log(`\nscout diff`)
      console.log(`  main: ${baseUrl}`)
      console.log(`  pr:   ${candUrl}`)
      console.log(`  steps: ${report.stepsRun}  diverged: ${report.divergedCount}  time: ${report.durationMs}ms\n`)
      for (const s of report.steps) {
        const badge = s.matched ? "MATCH   " : "DIVERGED"
        console.log(`  ${String(s.stepIndex).padStart(2, "0")}. [${badge}] ${s.label}`)
        if (!s.matched) {
          for (const d of s.diffs.slice(0, 3)) {
            console.log(`       ${d.path}: main=${JSON.stringify(d.baseline)}  pr=${JSON.stringify(d.candidate)}`)
          }
        }
      }
      if (report.shrunkDivergenceSteps.length > 0) {
        console.log(
          `\n  Shrunk minimal divergence (${report.rawStepsToDivergence} steps -> ${report.shrunkDivergenceSteps.length} step):`
        )
        console.log(`    ${report.shrunkDivergenceSteps.map((s) => s.label).join(" -> ")}\n`)
      }
    }
    process.exitCode = report.divergedCount > 0 ? 1 : 0
  } else if (cmd === "conform") {
    const url = positional[1]
    if (!url) {
      usage()
      process.exit(2)
    }
    let bundle = CHECKOUT_TLA_SPEC
    if (specFile) {
      const source = readFileSync(specFile, "utf8")
      const root = path.basename(specFile, path.extname(specFile))
      const cfgPath = configFile ?? specFile.replace(/\.tla$/i, ".cfg")
      const config = readFileSync(cfgPath, "utf8")
      bundle = {
        ...CHECKOUT_TLA_SPEC,
        root,
        modules: { [root]: source },
        config,
        brokenConfigs: []
      }
    }
    const { callTool } = await openScoutPage(browser, url)
    const report = await runConformanceHunt(callTool, bundle, CHECKOUT_CONFORMANCE_PLAN)
    const guided = bundle.brokenConfigs && bundle.brokenConfigs.length > 0
      ? await runSpecGuidedChaos(callTool, bundle)
      : { durationMs: 0, cases: [] }

    if (jsonMode) {
      console.log(JSON.stringify({ conform: report, guided }, null, 2))
    } else {
      console.log(`\nscout conform  ${url}`)
      console.log(
        `  spec: ${bundle.root}.tla (${report.modelCheck.status}, ${report.modelCheck.distinct} distinct states in ${report.modelCheck.durationMs}ms)`
      )
      console.log(
        `  trace: ${report.status.toUpperCase()}  matched: ${report.matched}/${report.observationsCount}  time: ${report.durationMs}ms\n`
      )
      if (report.status === "conforms") {
        console.log("  PASS — live trace conforms to TLA+ spec under faults & concurrency.")
      } else {
        console.log(
          `  FAIL — line ${report.failingLine ?? "?"}: ${report.message ?? report.status}`
        )
        for (const n of report.nearest.slice(0, 2)) {
          const diffs = n.differs
            .map((d) => `${d.var} is ${JSON.stringify(d.expected)} in spec, ${JSON.stringify(d.observed)} in live trace`)
            .join("; ")
          console.log(`    nearest ${n.action ?? "step"}: ${diffs}`)
        }
        if (report.shrunkSteps.length > 0) {
          console.log(
            `    shrunk (${report.rawSteps} -> ${report.shrunkSteps.length} step(s), ${report.shrinkAttempts} shrink replays): ${report.shrunkSteps.map((s) => s.label).join(" -> ")}`
          )
        }
      }
      if (guided.cases.length > 0) {
        console.log(`\n  spec-guided replay (${guided.cases.length} adversarial TLA+ counterexamples, ${guided.durationMs}ms):`)
        for (const c of guided.cases) {
          const verdict = c.reproducedBug ? "REPRODUCED LIVE" : "CONFORMS (SAFE)"
          console.log(
            `    • [${verdict}] ${c.label}  (${c.replayedSteps.map((s) => s.label).join(" -> ")})`
          )
        }
      }
      console.log("")
    }
    const anyFailed = report.status !== "conforms" || guided.cases.some((c) => c.reproducedBug)
    process.exitCode = anyFailed ? 1 : 0
  } else {
    usage()
    process.exit(2)
  }
} finally {
  await browser.close()
}
