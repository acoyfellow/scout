#!/usr/bin/env node
import { defaultHuntPlan, runCoverageHunt, runDifferentialOracle } from "../packages/scout/src/hunter.ts"

const args = process.argv.slice(2)
const cmd = args[0]

const usage = () => {
  console.log(`scout — autonomous WebMCP bug hunter & differential PR oracle

Usage:
  scout hunt <preview-url> [--json]
  scout diff <baseline-url> <candidate-url> [--json]

Examples:
  scout hunt https://scout.customer0.dev/
  scout diff "https://scout.customer0.dev/?mode=clean" "https://scout.customer0.dev/"`)
}

if (!cmd || cmd === "-h" || cmd === "--help") {
  usage()
  process.exit(0)
}

const jsonMode = args.includes("--json")
const positional = args.filter((a) => !a.startsWith("-"))

const loadPlaywright = async () => {
  const pwPath = process.env.SCOUT_PLAYWRIGHT_PATH ?? "playwright"
  const mod = await import(pwPath)
  return mod.default ?? mod
}

const openScoutPage = async (browser, url) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await page.goto(url, { waitUntil: "networkidle" })
  await page.waitForFunction(() => Boolean(window.__SCOUT__ && typeof window.__SCOUT__.callTool === "function"), {
    timeout: 10000
  })
  const callTool = async (name, input = {}) =>
    page.evaluate(
      async ({ toolName, toolInput }) => window.__SCOUT__.callTool(toolName, toolInput),
      { toolName: name, toolInput: input }
    )
  return { page, callTool }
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
    const { callTool } = await openScoutPage(browser, url)
    const report = await runCoverageHunt(callTool, { steps: defaultHuntPlan() })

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
          console.log(`  • [${f.severity.toUpperCase()}] ${f.invariantId}  (${f.rawStepCount} steps -> ${f.shrunkStepCount} minimal, ${f.shrinkAttempts} shrink replays)`)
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
    const diffPlan = defaultHuntPlan().filter((s) => s.kind !== "fault")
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
  } else {
    usage()
    process.exit(2)
  }
} finally {
  await browser.close()
}
