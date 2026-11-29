import { spawn } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

const pwMod = await import(process.env.SCOUT_PLAYWRIGHT_PATH ?? "playwright")
const { chromium } = pwMod.default ?? pwMod
const ROOT = path.resolve(import.meta.dirname, "..")
const URL = "http://127.0.0.1:5211/"

const waitForServer = async () => {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(URL)
      if (res.ok) return
    } catch {}
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error("Timed out waiting for Vite server on 5211")
}

const server = spawn(
  path.join(ROOT, "node_modules/.bin/vite"),
  ["--config", "client/vite.config.ts", "--host", "127.0.0.1", "--port", "5211"],
  {
    cwd: ROOT,
    stdio: "ignore"
  }
)

try {
  await waitForServer()
  const browser = await chromium.launch()

  const domPage = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const domStarted = performance.now()
  let domSteps = 0
  await domPage.goto(URL, { waitUntil: "networkidle" })
  domSteps++
  await domPage.getByTestId("apply-coupon").click()
  domSteps++
  const visibleTotal = (await domPage.getByTestId("ui-total").textContent())?.trim() ?? ""
  domSteps++
  await domPage.getByTestId("filter-pro").click()
  domSteps++
  await domPage.waitForTimeout(250)
  const emptyText = (await domPage.getByTestId("empty-catalog").textContent())?.trim() ?? ""
  domSteps++
  const pageOverflow = await domPage.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth
  )
  domSteps++
  const domDurationMs = Math.round(performance.now() - domStarted)
  await domPage.close()

  const domCaught = []
  const domMissed = []
  if (visibleTotal !== "$24.50") domCaught.push("checkout_total_matches_payload")
  else domMissed.push("checkout_total_matches_payload")
  if (emptyText.toLowerCase().includes("error") || emptyText.includes("500")) domCaught.push("zero_failed_fetches")
  else domMissed.push("zero_failed_fetches")
  if (pageOverflow) domCaught.push("no_horizontal_overflow")
  else domMissed.push("no_horizontal_overflow")

  const scoutPage = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await scoutPage.goto(URL, { waitUntil: "networkidle" })
  const scoutStarted = performance.now()
  const scoutRun = await scoutPage.evaluate(async () => {
    const scout = window.__SCOUT__
    await scout.callTool("diag_action", { name: "apply_coupon", params: { code: "SAVE50" } })
    await scout.callTool("diag_action", { name: "select_filter", params: { tag: "pro" } })
    const state = await scout.callTool("diag_state", {})
    const invariants = await scout.callTool("diag_invariants", {})
    const ticket = await scout.callTool("diag_repro_ticket", {})
    return {
      state,
      invariants,
      ticket,
      calls: scout.getRecentCalls().length
    }
  })
  const scoutDurationMs = Math.round(performance.now() - scoutStarted)

  const scoutCaught = scoutRun.ticket.failingIds ?? []
  const allBugIds = ["checkout_total_matches_payload", "zero_failed_fetches", "no_horizontal_overflow"]
  const scoutMissed = allBugIds.filter((id) => !scoutCaught.includes(id))

  const report = {
    measuredAt: new Date().toISOString(),
    browser: "Chromium (Playwright)",
    domAgent: {
      label: "Playwright DOM / visual check",
      durationMs: domDurationMs,
      steps: domSteps,
      bugsFound: domCaught.length,
      totalBugs: 3,
      caught: domCaught,
      missed: domMissed
    },
    scoutAgent: {
      label: "Scout WebMCP diagnostics",
      durationMs: scoutDurationMs,
      steps: scoutRun.calls,
      bugsFound: scoutCaught.length,
      totalBugs: 3,
      caught: scoutCaught,
      missed: scoutMissed
    },
    redactionVerified:
      scoutRun.state?.state?.sessionId === "[REDACTED]" &&
      scoutRun.state?.state?.authCookie === "[REDACTED]"
  }

  writeFileSync(path.join(ROOT, "bench/results.json"), JSON.stringify(report, null, 2) + "\n")
  writeFileSync(
    path.join(ROOT, "client/src/benchData.ts"),
    `export type BenchmarkArm = {
  readonly label: string
  readonly durationMs: number
  readonly steps: number
  readonly bugsFound: number
  readonly totalBugs: number
  readonly caught: readonly string[]
  readonly missed: readonly string[]
}

export type BenchmarkReport = {
  readonly measuredAt: string
  readonly browser: string
  readonly domAgent: BenchmarkArm
  readonly scoutAgent: BenchmarkArm
}

export const MEASURED_BENCHMARK: BenchmarkReport = ${JSON.stringify(
      {
        measuredAt: report.measuredAt,
        browser: report.browser,
        domAgent: report.domAgent,
        scoutAgent: report.scoutAgent
      },
      null,
      2
    )}
`
  )

  mkdirSync(path.join(ROOT, ".shots"), { recursive: true })
  const uiPage = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  const uiErrors = []
  uiPage.on("pageerror", (e) => uiErrors.push(e.message))
  await uiPage.goto(URL, { waitUntil: "networkidle" })
  await uiPage.getByTestId("run-scout").click()
  await uiPage.waitForTimeout(450)
  await uiPage.screenshot({ path: path.join(ROOT, ".shots/scout-desktop.png"), fullPage: false })
  const uiOverflowX = await uiPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)

  const mobPage = await browser.newPage({ viewport: { width: 390, height: 844 } })
  const mobErrors = []
  mobPage.on("pageerror", (e) => mobErrors.push(e.message))
  await mobPage.goto(URL, { waitUntil: "networkidle" })
  await mobPage.getByTestId("run-scout").click()
  await mobPage.waitForTimeout(450)
  await mobPage.screenshot({ path: path.join(ROOT, ".shots/scout-mobile.png"), fullPage: false })
  const mobOverflowX = await mobPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)

  await browser.close()
  console.log(JSON.stringify({ report, uiErrors, mobErrors, uiOverflowX, mobOverflowX }, null, 2))
} finally {
  server.kill("SIGTERM")
}
