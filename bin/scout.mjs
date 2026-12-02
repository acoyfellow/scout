#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { copyFileSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { defaultHuntPlan, runCoverageHunt, runDifferentialOracle } from "../packages/scout/src/hunter.ts"
import { renderAutoScoutScript } from "../packages/scout/src/worker.ts"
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
  scout hunt <preview-url> [--inject] [--auto] [--steps N] [--cmux surface:N] [--header "Name: Value"] [--header-env "Name: VAR"] [--storage-state auth.json] [--cdp http://127.0.0.1:9222] [--record out.webm] [--json]
  scout diff <baseline-url> <candidate-url> [--inject] [--auto] [--steps N] [--header "Name: Value"] [--header-env "Name: VAR"] [--storage-state auth.json] [--cdp http://127.0.0.1:9222] [--record out.webm] [--json]
  scout conform <preview-url> [--spec File.tla] [--config File.cfg] [--cmux surface:N] [--header "Name: Value"] [--header-env "Name: VAR"] [--storage-state auth.json] [--cdp http://127.0.0.1:9222] [--record out.webm] [--json]

Env auth (avoids secrets in argv / ps):
  SCOUT_CF_ACCESS_TOKEN              Sent as cf-access-token header
  CF_ACCESS_CLIENT_ID / _SECRET      Sent as CF-Access-Client-Id / CF-Access-Client-Secret

Examples:
  scout hunt https://scout.customer0.dev/
  SCOUT_CF_ACCESS_TOKEN="$(cloudflared access token --app https://pr-42.preview.example.com)" scout hunt https://pr-42.preview.example.com --inject --auto
  scout diff "https://scout.customer0.dev/?mode=clean" "https://scout.customer0.dev/"
  scout conform "https://scout.customer0.dev/?mode=clean"`)
}

if (!cmd || cmd === "-h" || cmd === "--help") {
  usage()
  process.exit(0)
}

const jsonMode = args.includes("--json")
const autoMode = args.includes("--auto")
const injectMode = args.includes("--inject")
const extraHeaders = {}
if (process.env.SCOUT_CF_ACCESS_TOKEN) {
  extraHeaders["cf-access-token"] = process.env.SCOUT_CF_ACCESS_TOKEN
}
if (process.env.CF_ACCESS_CLIENT_ID && process.env.CF_ACCESS_CLIENT_SECRET) {
  extraHeaders["CF-Access-Client-Id"] = process.env.CF_ACCESS_CLIENT_ID
  extraHeaders["CF-Access-Client-Secret"] = process.env.CF_ACCESS_CLIENT_SECRET
}
let specFile = null
let configFile = null
let recordFile = null
let storageStateFile = null
let cdpUrl = null
let cmuxSurface = null
let maxSteps = null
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
  if (arg === "--header-env") {
    const raw = args[++i] ?? ""
    const colon = raw.indexOf(":")
    if (colon > 0) {
      const headerName = raw.slice(0, colon).trim()
      const envName = raw.slice(colon + 1).trim()
      const envVal = process.env[envName]
      if (envVal) extraHeaders[headerName] = envVal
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
  if (arg === "--storage-state") {
    storageStateFile = args[++i] ?? null
    continue
  }
  if (arg === "--cdp") {
    cdpUrl = args[++i] ?? null
    continue
  }
  if (arg === "--cmux") {
    cmuxSurface = args[++i] ?? null
    continue
  }
  if (arg === "--steps") {
    const parsed = Number(args[++i])
    if (Number.isFinite(parsed) && parsed > 0) maxSteps = Math.floor(parsed)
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
  return maxSteps ? steps.slice(0, maxSteps) : steps
}

const openCmuxPage = async (surface, url) => {
  const targetOrigin = new URL(url)
  const runCmux = (cmuxArgs) =>
    execFileSync("cmux", ["browser", "--surface", surface, ...cmuxArgs], {
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024
    }).trim()

  const autoScript = injectMode
    ? renderAutoScoutScript({
        appName: targetOrigin.hostname,
        previewRef: targetOrigin.hostname
      })
    : null

  const currentUrl = runCmux(["get", "url"])
  if (currentUrl !== url) {
    runCmux(["goto", url])
    try {
      runCmux(["wait", "--load-state", "complete", "--timeout-ms", "15000"])
    } catch {}
    await new Promise((r) => setTimeout(r, 800))
  }

  const landed = new URL(runCmux(["get", "url"]))
  const redirectedToAuth =
    landed.hostname !== targetOrigin.hostname &&
    /sso|login|auth|access|okta|idp/i.test(landed.hostname + landed.pathname)
  if (redirectedToAuth) {
    throw new Error(`AUTH_REDIRECT: ${url} redirected to ${landed.origin}${landed.pathname} in cmux ${surface}.`)
  }

  const ensureScout = () => {
    const ready = runCmux(["eval", "Boolean(window.__SCOUT__ && typeof window.__SCOUT__.callTool === 'function')"])
    if (ready === "true") return
    if (autoScript) {
      const b64 = Buffer.from(autoScript, "utf8").toString("base64")
      runCmux(["eval", "window.__SCOUT_B64__=''"])
      for (let i = 0; i < b64.length; i += 2800) {
        const chunk = b64.slice(i, i + 2800)
        runCmux(["eval", `window.__SCOUT_B64__+=${JSON.stringify(chunk)};1`])
      }
      runCmux(["eval", "const __s=atob(window.__SCOUT_B64__);delete window.__SCOUT_B64__;(0,eval)(__s);Boolean(window.__SCOUT__)"])
      return
    }
    throw new Error(`window.__SCOUT__ not found in cmux ${surface}. Pass --inject to mount auto-scout.`)
  }

  ensureScout()

  const callTool = async (name, input = {}) => {
    ensureScout()
    const expr = `Promise.resolve(window.__SCOUT__.callTool(${JSON.stringify(name)}, ${JSON.stringify(input)})).then((r) => JSON.stringify(r))`
    const raw = runCmux(["eval", expr])
    try {
      return JSON.parse(raw)
    } catch {
      return { raw }
    }
  }

  return {
    callTool,
    finish: async () => {}
  }
}

const openScoutPage = async (browser, url, recordOut = null, reuseContext = false) => {
  const targetOrigin = new URL(url)
  const recDir = recordOut ? path.join(os.tmpdir(), `scout-rec-${Date.now()}-${Math.random().toString(16).slice(2)}`) : null
  if (recDir) mkdirSync(recDir, { recursive: true })
  const existingContext = reuseContext ? browser.contexts()[0] : null
  const context =
    existingContext ??
    (await browser.newContext({
      viewport: { width: 1280, height: 840 },
      extraHTTPHeaders: extraHeaders,
      ...(storageStateFile ? { storageState: storageStateFile } : {}),
      ...(recDir ? { recordVideo: { dir: recDir, size: { width: 1280, height: 840 } } } : {})
    }))
  const ownedContext = !existingContext
  const autoScript = injectMode
    ? renderAutoScoutScript({
        appName: targetOrigin.hostname,
        previewRef: targetOrigin.hostname
      })
    : null
  if (autoScript && ownedContext) {
    await context.addInitScript(autoScript)
  }
  const page = await context.newPage()
  if (autoScript && !ownedContext) {
    await page.addInitScript(autoScript)
  }
  if (!ownedContext && Object.keys(extraHeaders).length > 0) {
    await page.setExtraHTTPHeaders(extraHeaders)
  }
  const waitScoutReady = async () => {
    await page.waitForFunction(() => Boolean(window.__SCOUT__ && typeof window.__SCOUT__.callTool === "function"), {
      timeout: 15000
    })
  }
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 })
  await page.waitForLoadState("load", { timeout: 10000 }).catch(() => {})
  await page.waitForTimeout(700)
  const landedUrl = new URL(page.url())
  const redirectedToAuth =
    landedUrl.hostname !== targetOrigin.hostname &&
    /sso|login|auth|access|okta|idp/i.test(landedUrl.hostname + landedUrl.pathname)
  if (redirectedToAuth) {
    if (ownedContext) await context.close()
    else await page.close()
    throw new Error(
      `AUTH_REDIRECT: ${url} redirected to ${landedUrl.origin}${landedUrl.pathname}. Set SCOUT_CF_ACCESS_TOKEN="$(cloudflared access token --app ${targetOrigin.origin})", pass --storage-state <auth.json>, or attach via --cdp <http://127.0.0.1:9222>.`
    )
  }
  await waitScoutReady()
  const callTool = async (name, input = {}) => {
    try {
      const res = await page.evaluate(
        async ({ toolName, toolInput }) => window.__SCOUT__.callTool(toolName, toolInput),
        { toolName: name, toolInput: input }
      )
      if (name === "diag_action" && input?.name === "navigate") {
        await page.waitForLoadState("domcontentloaded", { timeout: 6000 }).catch(() => {})
        await page.waitForTimeout(400)
        await waitScoutReady()
      }
      return res
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (msg.includes("Execution context was destroyed") || msg.includes("navigation")) {
        await page.waitForLoadState("domcontentloaded", { timeout: 6000 }).catch(() => {})
        await page.waitForTimeout(400)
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
    const video = recordOut && ownedContext ? page.video() : null
    if (ownedContext) {
      await context.close()
    } else {
      await page.close()
    }
    if (video && recordOut) {
      const rawPath = await video.path()
      mkdirSync(path.dirname(path.resolve(recordOut)), { recursive: true })
      copyFileSync(rawPath, recordOut)
      if (recDir) rmSync(recDir, { recursive: true, force: true })
    }
  }
  return { context, page, callTool, finish }
}

const browser = cmuxSurface
  ? null
  : await (async () => {
      const { chromium } = await loadPlaywright()
      return cdpUrl ? chromium.connectOverCDP(cdpUrl) : chromium.launch()
    })()

try {
  if (cmd === "hunt") {
    const url = positional[1]
    if (!url) {
      usage()
      process.exit(2)
    }
    const session = cmuxSurface
      ? await openCmuxPage(cmuxSurface, url)
      : await openScoutPage(browser, url, recordFile, Boolean(cdpUrl))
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
      openScoutPage(browser, baseUrl, null, Boolean(cdpUrl)),
      openScoutPage(browser, candUrl, recordFile, Boolean(cdpUrl))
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
    await base.finish()
    await cand.finish()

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
    const session = cmuxSurface
      ? await openCmuxPage(cmuxSurface, url)
      : await openScoutPage(browser, url, recordFile, Boolean(cdpUrl))
    const { callTool } = session
    const report = await runConformanceHunt(callTool, bundle, CHECKOUT_CONFORMANCE_PLAN)
    const guided = bundle.brokenConfigs && bundle.brokenConfigs.length > 0
      ? await runSpecGuidedChaos(callTool, bundle)
      : { durationMs: 0, cases: [] }
    await session.finish()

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
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err)
  if (jsonMode) {
    console.log(JSON.stringify({ error: msg }, null, 2))
  } else {
    console.error(`\nscout error: ${msg}\n`)
  }
  process.exitCode = 2
} finally {
  if (browser && !cdpUrl) {
    await browser.close()
  }
}
