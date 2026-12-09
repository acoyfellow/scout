#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { computeDifferentialLiveReport, formatDiffLiveReport } from "../packages/scout/src/diffLive.ts"
import { defaultHuntPlan, runCoverageHunt, runDifferentialOracle } from "../packages/scout/src/hunter.ts"
import { verifySingleMutant } from "../packages/scout/src/layers/mutateDiff.ts"
import { startScoutMcpStdio } from "../packages/scout/src/mcp.ts"
import { runAlternatingAb } from "../packages/scout/src/ab.ts"
import { admitRatchetGuard } from "../packages/scout/src/ratchet.ts"
import { ALL_SEAM_CAPS, attachFrontierSeams, maybeWriteCapsule, runCapsuleDoubleReplay } from "../packages/scout/src/replayCli.ts"
import { BUILTIN_SELFTEST_PROBES, formatSelftestReport, runSelftest } from "../packages/scout/src/selftest.ts"
import { renderAutoScoutScript, renderPerfObserverScript } from "../packages/scout/src/worker.ts"
import {
  CHECKOUT_CONFORMANCE_PLAN,
  CHECKOUT_TLA_SPEC,
  runConformanceHunt,
  runSpecGuidedChaos
} from "../packages/scout/src/everystate.ts"
import {
  attachNetworkCollector,
  BUILTIN_LAYERS,
  findingsFromInvariants,
  findingsFromPerfSnapshot,
  formatAgentReport,
  loadCustomLayers,
  loadFindingReceipt,
  resolveLayers,
  runLayers,
  saveSweepReceipts
} from "../packages/scout/src/layers/runner.ts"

const args = process.argv.slice(2)
const cmd = args[0]

const usage = () => {
  console.log(`scout — web app state-machine & browser bug verifier (${BUILTIN_LAYERS.length} built-in layers)

Core Commands:
  scout sweep <url> [--pack fast|deep|all|perf|bugs|a11y|chaos|agent|frontier|mutate] [--layers id1,id2] [--seed str] [--capsule out.json] [--inject] [--agent] [--json]
  scout verify <finding-id-or-json> [--inject] [--json]
  scout diff-live <prod-url> <preview-url> [--pack fast|deep|a11y|bugs] [--layers id1,id2] [--inject] [--json]
  scout ab <url-a> <url-b> [--pairs 2] [--pack perf|fast|deep] [--layers id1,id2] [--inject] [--json]
  scout ratchet <finding-id-or-json> --before <path> --after <path> [--json]
  scout mcp

Additional Commands:
  scout replay <capsule.json> [--inject] [--json]
  scout selftest <url> [--inject] [--json]
  scout hunt <preview-url> [--inject] [--auto] [--steps N] [--json]
  scout diff <baseline-url> <candidate-url> [--inject] [--auto] [--json]
  scout conform <preview-url> [--spec File.tla] [--config File.cfg] [--json]
  scout bench <url> [--vs <baseline-url>] [--runs 3] [--json]
  scout onboard <url> [--report /api/scout/report] [--pack fast|deep|perf|bugs] [--json]

Env auth (avoids secrets in argv / ps):
  SCOUT_CF_ACCESS_TOKEN              Sent as cf-access-token header
  CF_ACCESS_CLIENT_ID / _SECRET      Sent as CF-Access-Client-Id / CF-Access-Client-Secret
  --header-env "Name: VAR"           Read any header value from an environment variable
  --cdp http://127.0.0.1:9222        Reuse an existing logged-in browser session
  --storage-state auth.json          Load Playwright cookies/localStorage state

Examples:
  scout sweep https://your-site.com --inject --agent
  scout verify <finding-id>
  scout diff-live https://prod.example.com https://pr-42.example.com --inject --agent
  scout mcp`)
}

if (cmd === "mcp") {
  await startScoutMcpStdio(fileURLToPath(import.meta.url))
  process.exit(0)
} else if (cmd === "ratchet") {
  const idArg = args.slice(1).find((a, idx, arr) => !a.startsWith("-") && !["--before", "--after"].includes(arr[idx - 1] ?? ""))
  const bIdx = args.indexOf("--before")
  const aIdx = args.indexOf("--after")
  const bPath = bIdx >= 0 ? args[bIdx + 1] : null
  const aPath = aIdx >= 0 ? args[aIdx + 1] : null
  if (!idArg || !bPath || !aPath) {
    usage()
    process.exit(2)
  }
  const receipt = loadFindingReceipt(process.cwd(), idArg)
  if (!receipt) {
    console.error(`scout ratchet error: finding receipt not found: ${idArg}`)
    process.exit(2)
  }
  const res = admitRatchetGuard({
    cwd: process.cwd(),
    finding: receipt,
    beforePath: path.resolve(bPath),
    afterPath: path.resolve(aPath)
  })
  if (args.includes("--json")) {
    console.log(JSON.stringify(res, null, 2))
  } else {
    console.log(`\nscout ratchet ${receipt.id} — ${res.admitted ? "ADMITTED" : "REJECTED"}`)
    console.log(`  guard:  ${res.guard.id} (${res.guard.kind})`)
    console.log(`  gate:   before=${res.beforeHits} hit(s)  after=${res.afterHits} hit(s)`)
    console.log(`  result: ${res.reason}\n`)
  }
  process.exit(res.admitted ? 0 : 1)
} else if (!cmd || cmd === "-h" || cmd === "--help") {
  usage()
  process.exit(0)
}

const jsonMode = args.includes("--json")
const agentMode = args.includes("--agent")
const noReceipts = args.includes("--no-receipts")
const autoMode = args.includes("--auto")
let injectMode = args.includes("--inject")
const mutationsMode = args.includes("--mutations")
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
let maxSteps = null
let viewportSpec = null
let throttleSpec = null
let vsUrl = null
let benchRuns = 3
let abPairs = 2
let packName = null
let explicitLayers = null
let spockSpecFile = null
let spockModelName = null
let spockMapFile = null
let semguardRootDir = null
let mutateRepoDir = null
let mutateTestCmd = null
let mutateFileOpt = null
let mutateBaseOpt = "HEAD~1"
let beforePathOpt = null
let afterPathOpt = null
let seedOpt = "scout-v1"
let capsulePathOpt = null
let reportPathOpt = "/api/scout/report"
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
  if (arg === "--steps") {
    const parsed = Number(args[++i])
    if (Number.isFinite(parsed) && parsed > 0) maxSteps = Math.floor(parsed)
    continue
  }
  if (arg === "--viewport") {
    viewportSpec = args[++i] ?? null
    continue
  }
  if (arg === "--throttle") {
    throttleSpec = args[++i] ?? null
    continue
  }
  if (arg === "--vs") {
    vsUrl = args[++i] ?? null
    continue
  }
  if (arg === "--runs") {
    const parsed = Number(args[++i])
    if (Number.isFinite(parsed) && parsed > 0) benchRuns = Math.min(10, Math.floor(parsed))
    continue
  }
  if (arg === "--pairs") {
    const parsed = Number(args[++i])
    if (Number.isFinite(parsed) && parsed > 0) abPairs = Math.min(6, Math.floor(parsed))
    continue
  }
  if (arg === "--pack") {
    packName = args[++i] ?? null
    continue
  }
  if (arg === "--layers") {
    explicitLayers = (args[++i] ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
    continue
  }
  if (arg === "--spock") {
    spockSpecFile = args[++i] ?? null
    continue
  }
  if (arg === "--spock-model") {
    spockModelName = args[++i] ?? null
    continue
  }
  if (arg === "--spock-map") {
    spockMapFile = args[++i] ?? null
    continue
  }
  if (arg === "--semguard") {
    const nextArg = args[i + 1]
    if (nextArg && !nextArg.startsWith("-")) {
      semguardRootDir = args[++i]
    } else {
      semguardRootDir = process.cwd()
    }
    continue
  }
  if (arg === "--mutate") {
    const nextArg = args[i + 1]
    if (nextArg && !nextArg.startsWith("-")) {
      mutateRepoDir = args[++i]
    } else {
      mutateRepoDir = process.cwd()
    }
    continue
  }
  if (arg === "--mutate-test") {
    mutateTestCmd = args[++i] ?? null
    continue
  }
  if (arg === "--mutate-file") {
    mutateFileOpt = args[++i] ?? null
    continue
  }
  if (arg === "--mutate-base") {
    mutateBaseOpt = args[++i] ?? "HEAD~1"
    continue
  }
  if (arg === "--before") {
    beforePathOpt = args[++i] ?? null
    continue
  }
  if (arg === "--after") {
    afterPathOpt = args[++i] ?? null
    continue
  }
  if (arg === "--seed") {
    seedOpt = args[++i] ?? "scout-v1"
    continue
  }
  if (arg === "--capsule") {
    capsulePathOpt = args[++i] ?? null
    continue
  }
  if (arg === "--report") {
    reportPathOpt = args[++i] ?? "/api/scout/report"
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

const NET_PROFILES = {
  slow3g: { offline: false, latency: 400, downloadThroughput: (500 * 1024) / 8, uploadThroughput: (500 * 1024) / 8 },
  fast3g: { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 },
  "4g": { offline: false, latency: 40, downloadThroughput: (10 * 1024 * 1024) / 8, uploadThroughput: (3 * 1024 * 1024) / 8 }
}

const applyThrottle = async (page, spec) => {
  if (!spec) return
  const parts = String(spec).split(",").map((s) => s.trim()).filter(Boolean)
  let cpuRate = null
  let netProfile = null
  for (const part of parts) {
    const [k, v] = part.split("=").map((s) => s.trim().toLowerCase())
    if (k === "cpu") {
      const n = Number(v)
      if (Number.isFinite(n) && n >= 1) cpuRate = n
    } else if (k === "net" && NET_PROFILES[v]) {
      netProfile = NET_PROFILES[v]
    }
  }
  if (!cpuRate && !netProfile) return
  const cdp = await page.context().newCDPSession(page)
  if (cpuRate) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuRate })
  if (netProfile) await cdp.send("Network.emulateNetworkConditions", netProfile)
}

const openScoutPage = async (
  browser,
  url,
  recordOut = null,
  reuseContext = false,
  forcePerf = false,
  onBeforeNavigate = null
) => {
  const targetOrigin = new URL(url)
  const recDir = recordOut ? path.join(os.tmpdir(), `scout-rec-${Date.now()}-${Math.random().toString(16).slice(2)}`) : null
  if (recDir) mkdirSync(recDir, { recursive: true })
  const existingContext = reuseContext ? browser.contexts()[0] : null
  const parsedViewport = (() => {
    const m = /^(\d+)x(\d+)$/i.exec(String(viewportSpec || "").trim())
    return m ? { width: Number(m[1]), height: Number(m[2]) } : { width: 1280, height: 840 }
  })()
  const isLoopback = targetOrigin.hostname === "127.0.0.1" || targetOrigin.hostname === "localhost"
  const hasExtraHeaders = Object.keys(extraHeaders).length > 0
  const context =
    existingContext ??
    (await browser.newContext({
      viewport: parsedViewport,
      ...(storageStateFile ? { storageState: storageStateFile } : {}),
      ...(recDir ? { recordVideo: { dir: recDir, size: parsedViewport } } : {})
    }))
  const ownedContext = !existingContext
  if (ownedContext && hasExtraHeaders) {
    await context.route("**/*", async (route) => {
      const req = route.request()
      try {
        if (new URL(req.url()).origin === targetOrigin.origin) {
          await route.continue({ headers: { ...req.headers(), ...extraHeaders } })
          return
        }
      } catch {}
      await route.continue()
    })
  }
  const autoScript = injectMode
    ? renderAutoScoutScript({
        appName: targetOrigin.hostname,
        previewRef: targetOrigin.hostname,
        allowMutations: mutationsMode || isLoopback
      })
    : null
  const perfScript = forcePerf && !autoScript ? renderPerfObserverScript() : null
  if (ownedContext) {
    if (perfScript) await context.addInitScript(perfScript)
    if (autoScript) await context.addInitScript(autoScript)
  }
  const page = await context.newPage()
  if (!ownedContext) {
    if (perfScript) await page.addInitScript(perfScript)
    if (autoScript) await page.addInitScript(autoScript)
  }
  if (!ownedContext && hasExtraHeaders) {
    await page.route("**/*", async (route) => {
      const req = route.request()
      try {
        if (new URL(req.url()).origin === targetOrigin.origin) {
          await route.continue({ headers: { ...req.headers(), ...extraHeaders } })
          return
        }
      } catch {}
      await route.continue()
    })
  }
  await applyThrottle(page, throttleSpec)
  let cdp = null
  if (onBeforeNavigate) {
    cdp = await page.context().newCDPSession(page).catch(() => null)
    await onBeforeNavigate({ page, cdp })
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
  return { context, page, cdp, callTool, finish }
}

const findFallbackChromium = () => {
  const cacheDir = path.join(os.homedir(), "Library", "Caches", "ms-playwright")
  if (existsSync(cacheDir)) {
    const dirs = readdirSync(cacheDir)
      .filter((d) => d.startsWith("chromium_headless_shell-"))
      .sort()
      .reverse()
    for (const d of dirs) {
      for (const sub of ["chrome-headless-shell-mac-arm64", "chrome-headless-shell-mac-x64", "chrome-linux"]) {
        const candidate = path.join(cacheDir, d, sub, "chrome-headless-shell")
        if (existsSync(candidate)) return candidate
      }
    }
  }
  const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  return existsSync(chrome) ? chrome : null
}

const browser = await (async () => {
  const { chromium } = await loadPlaywright()
  if (cdpUrl) return chromium.connectOverCDP(cdpUrl)
  try {
    return await chromium.launch()
  } catch (err) {
    const fallback = findFallbackChromium()
    if (fallback) return chromium.launch({ executablePath: fallback })
    throw err
  }
})()

try {
  if (cmd === "hunt") {
    const url = positional[1]
    if (!url) {
      usage()
      process.exit(2)
    }
    const session = await openScoutPage(browser, url, recordFile, Boolean(cdpUrl))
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
    const session = await openScoutPage(browser, url, recordFile, Boolean(cdpUrl))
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
  } else if (cmd === "bench") {
    const url = positional[1]
    if (!url) {
      usage()
      process.exit(2)
    }
    const median = (arr) => {
      const nums = arr.filter((n) => typeof n === "number" && Number.isFinite(n)).sort((a, b) => a - b)
      if (!nums.length) return 0
      const mid = Math.floor(nums.length / 2)
      return nums.length % 2 === 1 ? nums[mid] : Number(((nums[mid - 1] + nums[mid]) / 2).toFixed(2))
    }
    const measureTarget = async (targetUrl) => {
      const passes = []
      const actionBudget = maxSteps ?? 4
      for (let r = 0; r < benchRuns; r++) {
        const session = await openScoutPage(browser, targetUrl, null, Boolean(cdpUrl), true)
        await session.page.waitForTimeout(900)
        const preDom = await session.page.evaluate(() => document.getElementsByTagName("*").length)
        const actionsRes = await session.callTool("diag_actions", {}).catch(() => ({ actions: [] }))
        const actions = (actionsRes.actions ?? []).slice(0, actionBudget)
        const measuredActions = []
        for (const a of actions) {
          await session.page.evaluate(() => { if (window.__SCOUT_PERF__) window.__SCOUT_PERF__.markInput() })
          const t0 = Date.now()
          await session.callTool("diag_action", { name: a.name, params: (a.examples && a.examples[0]) || {} }).catch(() => {})
          await session.page.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res))))
          const dt = Date.now() - t0
          measuredActions.push({ action: a.name, ms: dt })
        }
        await session.page.waitForTimeout(250)
        const snap = await session.page.evaluate(() => (window.__SCOUT_PERF__ ? window.__SCOUT_PERF__.snapshot() : null))
        const inv = await session.callTool("diag_invariants", {}).catch(() => ({ failingCount: 0, failingIds: [] }))
        await session.finish()
        if (snap) {
          const actTimes = measuredActions.map((x) => x.ms).sort((a, b) => a - b)
          const p95Measured = actTimes.length ? actTimes[Math.min(actTimes.length - 1, Math.floor(actTimes.length * 0.95))] : 0
          passes.push({
            ...snap,
            p95ActionMs: snap.p95ActionMs || p95Measured,
            measuredActions,
            domGrowth: Math.max(0, snap.domNodes - preDom),
            invariantFailures: inv.failingCount ?? 0,
            failingIds: inv.failingIds ?? []
          })
        }
      }
      const last = passes[passes.length - 1] ?? {}
      const summary = {
        url: targetUrl,
        runs: passes.length,
        throttle: throttleSpec ?? "none",
        ttfbMs: Math.round(median(passes.map((p) => p.ttfbMs))),
        fcpMs: passes.some((p) => p.fcpMs !== null) ? Math.round(median(passes.map((p) => p.fcpMs))) : null,
        loadMs: Math.round(median(passes.map((p) => p.loadMs))),
        maxFrameMs: Math.round(median(passes.map((p) => p.maxFrameMs))),
        maxBlockingMs: Math.round(median(passes.map((p) => p.maxBlockingMs))),
        longFrameCount: Math.round(median(passes.map((p) => p.longFrameCount))),
        p95ActionMs: Math.round(median(passes.map((p) => p.p95ActionMs))),
        cls: Number(median(passes.map((p) => p.cls)).toFixed(4)),
        bootRequests: Math.round(median(passes.map((p) => p.bootRequests))),
        totalTransferKb: Number(median(passes.map((p) => p.totalTransferKb)).toFixed(1)),
        domNodes: Math.round(median(passes.map((p) => p.domNodes))),
        domGrowth: Math.round(median(passes.map((p) => p.domGrowth))),
        iframes: Math.round(median(passes.map((p) => p.iframes))),
        heapMb: passes.some((p) => p.heapMb !== null) ? Number(median(passes.map((p) => p.heapMb)).toFixed(1)) : null,
        invariantFailures: Math.max(...passes.map((p) => p.invariantFailures), 0),
        bottlenecks: last.bottlenecks ?? [],
        longFrames: (last.longFrames ?? []).slice(0, 4),
        slowestResources: (last.slowestResources ?? []).slice(0, 5),
        largestResources: (last.largestResources ?? []).slice(0, 5),
        serialWaterfalls: last.serialWaterfalls ?? []
      }
      return summary
    }

    const cand = await measureTarget(url)
    const base = vsUrl ? await measureTarget(vsUrl) : null
    const regressions = []
    if (base) {
      if (cand.maxBlockingMs > Math.max(base.maxBlockingMs * 1.2 + 30, 80)) {
        regressions.push(`maxBlockingMs ${base.maxBlockingMs}ms -> ${cand.maxBlockingMs}ms`)
      }
      if (cand.p95ActionMs > Math.max(base.p95ActionMs * 1.2 + 30, 120)) {
        regressions.push(`p95ActionMs ${base.p95ActionMs}ms -> ${cand.p95ActionMs}ms`)
      }
      if (cand.cls > base.cls + 0.05) {
        regressions.push(`cls ${base.cls} -> ${cand.cls}`)
      }
      if (cand.bootRequests > base.bootRequests + 2) {
        regressions.push(`bootRequests ${base.bootRequests} -> ${cand.bootRequests}`)
      }
      if (cand.totalTransferKb > base.totalTransferKb + 100) {
        regressions.push(`totalTransferKb ${base.totalTransferKb}KB -> ${cand.totalTransferKb}KB`)
      }
    }

    if (jsonMode) {
      console.log(JSON.stringify({ candidate: cand, baseline: base, regressions }, null, 2))
    } else {
      console.log(`\nscout bench  ${url}  (${cand.runs} run median, throttle=${cand.throttle})`)
      console.log(`  load: ${cand.loadMs}ms  ttfb: ${cand.ttfbMs}ms  fcp: ${cand.fcpMs ?? "-"}ms  cls: ${cand.cls}`)
      console.log(`  main-thread: maxFrame=${cand.maxFrameMs}ms  maxBlocking=${cand.maxBlockingMs}ms  longFrames=${cand.longFrameCount}`)
      console.log(`  interactions: p95=${cand.p95ActionMs}ms  invariants=${cand.invariantFailures === 0 ? "PASS" : `${cand.invariantFailures} FAIL`}`)
      console.log(`  network & dom: requests=${cand.bootRequests}  transfer=${cand.totalTransferKb}KB  dom=${cand.domNodes} (+${cand.domGrowth})  iframes=${cand.iframes}${cand.heapMb !== null ? `  heap=${cand.heapMb}MB` : ""}`)
      if (cand.bottlenecks.length > 0) {
        console.log(`\n  Top bottlenecks:`)
        for (const b of cand.bottlenecks.slice(0, 5)) {
          console.log(`    • [${b.severity.toUpperCase()}] ${b.kind}: ${b.detail}`)
        }
      }
      if (cand.slowestResources.length > 0) {
        console.log(`\n  Slowest resources:`)
        for (const r of cand.slowestResources.slice(0, 5)) {
          console.log(`    • ${String(r.durationMs).padStart(4, " ")}ms  ${String(r.transferKb).padStart(6, " ")}KB  [${r.type}] ${r.url}`)
        }
      }
      if (base) {
        const delta = (a, b, unit = "") => {
          const d = Number((b - a).toFixed(2))
          return `${a}${unit} -> ${b}${unit} (${d >= 0 ? "+" : ""}${d}${unit})`
        }
        console.log(`\n  vs baseline (${vsUrl}):`)
        console.log(`    load:         ${delta(base.loadMs, cand.loadMs, "ms")}`)
        console.log(`    maxBlocking:  ${delta(base.maxBlockingMs, cand.maxBlockingMs, "ms")}`)
        console.log(`    p95Action:    ${delta(base.p95ActionMs, cand.p95ActionMs, "ms")}`)
        console.log(`    cls:          ${delta(base.cls, cand.cls)}`)
        console.log(`    requests:     ${delta(base.bootRequests, cand.bootRequests)}`)
        console.log(`    transfer:     ${delta(base.totalTransferKb, cand.totalTransferKb, "KB")}`)
        console.log(`    domNodes:     ${delta(base.domNodes, cand.domNodes)}`)
        console.log(regressions.length === 0 ? `\n  PASS — 0 speed regressions.` : `\n  FAIL — ${regressions.length} speed regression(s): ${regressions.join(", ")}`)
      }
      console.log("")
    }
    process.exitCode = regressions.length > 0 || cand.invariantFailures > 0 ? 1 : 0
  } else if (cmd === "sweep" || cmd === "verify" || cmd === "onboard") {
    let targetUrl = positional[1]
    let verifyReceipt = null
    if (cmd === "onboard") {
      if (!targetUrl) {
        usage()
        process.exit(2)
      }
      if (!packName && !explicitLayers) packName = "fast"
    }
    if (cmd === "verify") {
      if (!targetUrl) {
        usage()
        process.exit(2)
      }
      verifyReceipt = loadFindingReceipt(process.cwd(), targetUrl)
      if (!verifyReceipt || !verifyReceipt.verifySpec) {
        throw new Error(`Finding receipt not found: ${targetUrl}`)
      }
      if (verifyReceipt.layer === "mutate:diff" && verifyReceipt.verifySpec.steps?.[0]) {
        const t0 = Date.now()
        const step = verifyReceipt.verifySpec.steps[0]
        const res = verifySingleMutant(step)
        const result = {
          id: verifyReceipt.id,
          url: verifyReceipt.verifySpec.url,
          layer: "mutate:diff",
          status: res.killed ? "FIXED" : "STILL_FAIL",
          durationMs: Date.now() - t0,
          detail: res.detail
        }
        if (jsonMode) {
          console.log(JSON.stringify(result, null, 2))
        } else {
          console.log(`\nscout verify ${verifyReceipt.id} (${result.durationMs}ms) — ${result.status}`)
          console.log(`  ${res.detail}\n`)
        }
        if (browser && !cdpUrl) await browser.close()
        process.exit(res.killed ? 0 : 1)
      }
      targetUrl = verifyReceipt.verifySpec.url
      if (verifyReceipt.verifySpec.layer && !verifyReceipt.verifySpec.layer.startsWith("core:")) {
        explicitLayers = [verifyReceipt.verifySpec.layer]
      } else {
        explicitLayers = []
      }
    }
    if (!targetUrl) {
      usage()
      process.exit(2)
    }

    const sweepStart = Date.now()
    const customLayers = await loadCustomLayers(process.cwd())
    const allLayers = [...BUILTIN_LAYERS, ...customLayers]
    const activeLayers =
      cmd === "verify" && explicitLayers && explicitLayers.length === 0
        ? []
        : resolveLayers(allLayers, packName, explicitLayers)

    let collector = null
    const session = await openScoutPage(
      browser,
      targetUrl,
      recordFile,
      Boolean(cdpUrl),
      true,
      async ({ page, cdp }) => {
        collector = attachNetworkCollector(page)
        const caps = new Set(["dom", "fetch", "network", "keyboard", "viewport"])
        caps.add("multipage")
        caps.add("clock")
        caps.add("targets")
        if (cdp) caps.add("cdp")
        for (const layer of activeLayers) {
          if (layer.beforeNavigate && layer.needs.every((c) => caps.has(c))) {
            await layer.beforeNavigate({ page, cdp, capabilities: caps }).catch(() => {})
          }
        }
      }
    )

    const seams = attachFrontierSeams(session.page, seedOpt)
    try {
      await session.page.waitForTimeout(800)
      const actionsRes = await session.callTool("diag_actions", {}).catch(() => ({ actions: [] }))
      const discoveredActions = Array.isArray(actionsRes.actions) ? actionsRes.actions : []
      const inv = await session.callTool("diag_invariants", {}).catch(() => ({ checks: [] }))
      const perfSnap = await session.page
        .evaluate(() => (window.__SCOUT_PERF__ ? window.__SCOUT_PERF__.snapshot() : null))
        .catch(() => null)

      const seedFindings = [
        ...findingsFromInvariants(targetUrl, inv),
        ...findingsFromPerfSnapshot(targetUrl, perfSnap)
      ]

      const caps = new Set(["dom", "fetch", "network", "keyboard", "viewport"])
      caps.add("multipage")
      caps.add("clock")
      caps.add("targets")
      if (session.cdp) caps.add("cdp")

      const { findings, timings } = await runLayers(
        activeLayers,
        {
          url: targetUrl,
          page: session.page,
          cdp: session.cdp,
          callTool: session.callTool,
          capabilities: caps,
          networkLog: collector?.networkLog ?? [],
          wsEvents: collector?.wsEvents ?? [],
          consoleLog: collector?.consoleLog ?? [],
          pageErrors: collector?.pageErrors ?? [],
          spockSpec: spockSpecFile ? path.resolve(spockSpecFile) : null,
          spockModel: spockModelName,
          spockMap: spockMapFile ? path.resolve(spockMapFile) : null,
          semguardRoot: semguardRootDir ? path.resolve(semguardRootDir) : null,
          mutateRepo: mutateRepoDir ? path.resolve(mutateRepoDir) : null,
          mutateTestCmd,
          mutateFile: mutateFileOpt,
          mutateBase: mutateBaseOpt,
          ...seams.fields,
          discoveredActions
        },
        seedFindings
      )

      if (cmd === "verify" && verifyReceipt) {
        const match = findings.find(
          (f) => f.id === verifyReceipt.id || f.verifySpec?.checkId === verifyReceipt.verifySpec?.checkId
        )
        const fixed = !match
        const result = {
          id: verifyReceipt.id,
          url: targetUrl,
          layer: verifyReceipt.layer,
          status: fixed ? "FIXED" : "STILL_FAIL",
          durationMs: Date.now() - sweepStart,
          before: verifyReceipt.metric ?? verifyReceipt.title,
          after: match ? match.metric ?? match.title : null
        }
        if (jsonMode) {
          console.log(JSON.stringify(result, null, 2))
        } else {
          console.log(
            `\nscout verify ${verifyReceipt.id} (${result.durationMs}ms) — ${result.status}`
          )
          if (match) {
            console.log(`  still failing: ${match.title}`)
            console.log(`  where: ${match.attribution}`)
          } else {
            console.log(`  verified cleared: ${verifyReceipt.title}`)
          }
          console.log("")
        }
        process.exitCode = fixed ? 0 : 1
      } else if (cmd === "onboard") {
        const parsedTarget = new URL(targetUrl)
        const appSlug = parsedTarget.hostname.split(".")[0] || "app"
        const workerOneLiner = `export default withScout(app, { mode: "prod", appName: ${JSON.stringify(appSlug)}, reportUrl: ${JSON.stringify(reportPathOpt)} })`
        const honoOneLiner = `app.use("*", scoutMiddleware({ mode: "prod", appName: ${JSON.stringify(appSlug)}, reportUrl: ${JSON.stringify(reportPathOpt)} }))`
        const ciOneLiner = `npx scout sweep ${targetUrl} --pack fast --inject`
        const saved = noReceipts ? null : saveSweepReceipts(process.cwd(), targetUrl, findings)
        const onboardResult = {
          url: targetUrl,
          appName: appSlug,
          durationMs: Date.now() - sweepStart,
          findingsCount: findings.length,
          highOrCritical: findings.filter((f) => f.severity === "critical" || f.severity === "high").length,
          receiptsDir: saved?.dir ?? null,
          snippets: {
            worker: `import { withScout } from "@acoyfellow/scout/worker"\n${workerOneLiner}`,
            hono: `import { scoutMiddleware } from "@acoyfellow/scout/worker"\n${honoOneLiner}`,
            ci: ciOneLiner
          },
          findings
        }
        if (jsonMode) {
          console.log(JSON.stringify(onboardResult, null, 2))
        } else {
          console.log(`\nscout onboard ${targetUrl} (${onboardResult.durationMs}ms)`)
          console.log(`  baseline sweep: ${findings.length} finding(s) (${onboardResult.highOrCritical} high/critical)`)
          if (saved) console.log(`  receipts: ${saved.dir}`)
          console.log(`\n  1-line Cloudflare Worker prod watchdog:`)
          console.log(`    import { withScout } from "@acoyfellow/scout/worker"`)
          console.log(`    ${workerOneLiner}`)
          console.log(`\n  1-line Hono prod watchdog:`)
          console.log(`    import { scoutMiddleware } from "@acoyfellow/scout/worker"`)
          console.log(`    ${honoOneLiner}`)
          console.log(`\n  Post-deploy CI gate:`)
          console.log(`    ${ciOneLiner}\n`)
        }
        process.exitCode = onboardResult.highOrCritical > 0 ? 1 : 0
      } else {
        const report = {
          url: targetUrl,
          timestamp: new Date().toISOString(),
          durationMs: Date.now() - sweepStart,
          findings,
          layers: timings,
          summary: {
            total: findings.length,
            bugs: findings.filter((f) => f.kind === "bug").length,
            perf: findings.filter((f) => f.kind === "perf").length,
            critical: findings.filter((f) => f.severity === "critical").length,
            high: findings.filter((f) => f.severity === "high").length
          }
        }
        if (!noReceipts) saveSweepReceipts(process.cwd(), report)
        const savedCapsulePath = await maybeWriteCapsule({
          cwd: process.cwd(),
          page: session.page,
          url: targetUrl,
          seed: seedOpt,
          layers: activeLayers,
          trace: seams.trace,
          findings,
          explicitPath: capsulePathOpt,
          noReceipts
        })
        if (jsonMode) {
          console.log(JSON.stringify({ ...report, capsulePath: savedCapsulePath }, null, 2))
        } else {
          console.log("\n" + formatAgentReport(report) + "\n")
          if (!agentMode && !noReceipts && report.findings.length > 0) {
            console.log(`Receipts saved to .scout/findings/ (re-check any one with: scout verify <id>)\n`)
          }
          if (savedCapsulePath) {
            console.log(`Failure capsule saved: ${savedCapsulePath} (replay 2x with: scout replay ${savedCapsulePath})\n`)
          }
        }
        process.exitCode = findings.some((f) => f.severity === "critical" || f.severity === "high") ? 1 : 0
      }
    } finally {
      await seams.cleanupActors()
      await session.finish()
    }
  } else if (cmd === "replay") {
    const capFile = positional[1]
    if (!capFile) {
      usage()
      process.exit(2)
    }
    const customLayers = await loadCustomLayers(process.cwd())
    const allLayers = [...BUILTIN_LAYERS, ...customLayers]
    const out = await runCapsuleDoubleReplay({
      capFile,
      allLayers,
      resolveLayers,
      runLayers,
      openPage: (u, onReady) => openScoutPage(browser, u, null, Boolean(cdpUrl), true, onReady),
      attachNetwork: attachNetworkCollector
    })
    if (jsonMode) {
      console.log(JSON.stringify({ ...out.comparison, durationMs: out.durationMs }, null, 2))
    } else {
      console.log(`\nscout replay ${out.capsule.id} (seed=${out.capsule.seed}, ${out.durationMs}ms)`)
      console.log(`  url:     ${out.capsule.url}`)
      console.log(`  verdict: ${out.comparison.summary}\n`)
    }
    process.exitCode = out.comparison.deterministic ? 0 : 1
  } else if (cmd === "ab") {
    injectMode = true
    const urlA = positional[1]
    const urlB = positional[2]
    if (!urlA || !urlB) {
      usage()
      process.exit(2)
    }
    const pairs = Number.isFinite(abPairs) && abPairs >= 1 ? Math.floor(abPairs) : 2
    const customLayers = await loadCustomLayers(process.cwd())
    const allLayers = [...BUILTIN_LAYERS, ...customLayers]
    const activeLayers = resolveLayers(allLayers, packName ?? "perf", explicitLayers)

    const sweepOne = async (targetUrl) => {
      const started = Date.now()
      let collector = null
      const session = await openScoutPage(
        browser,
        targetUrl,
        null,
        Boolean(cdpUrl),
        true,
        async ({ page, cdp }) => {
          collector = attachNetworkCollector(page)
          const caps = new Set(["dom", "fetch", "network", "keyboard", "viewport"])
          if (cdp) caps.add("cdp")
          for (const layer of activeLayers) {
            if (layer.beforeNavigate && layer.needs.every((c) => caps.has(c))) {
              await layer.beforeNavigate({ page, cdp, capabilities: caps }).catch(() => {})
            }
          }
        }
      )
      try {
        await session.page.waitForTimeout(450)
        const caps = new Set(["dom", "fetch", "network", "keyboard", "viewport"])
        if (session.cdp) caps.add("cdp")
        const { findings } = await runLayers(
          activeLayers,
          {
            url: targetUrl,
            page: session.page,
            cdp: session.cdp,
            callTool: session.callTool,
            capabilities: caps,
            networkLog: collector?.networkLog ?? [],
            wsEvents: collector?.wsEvents ?? [],
            consoleLog: collector?.consoleLog ?? [],
            pageErrors: collector?.pageErrors ?? [],
            discoveredActions: []
          },
          []
        )
        return { durationMs: Date.now() - started, findingsCount: findings.length }
      } finally {
        await session.finish()
      }
    }

    const report = await runAlternatingAb(urlA, urlB, sweepOne, { pairs })
    if (jsonMode) {
      console.log(JSON.stringify(report, null, 2))
    } else {
      console.log(
        `\nscout ab (${report.schedule.join(" ")}) — verdict=${report.verdict.toUpperCase()} (noisy rounds: ${report.noisyRounds}/${report.samples.length})`
      )
      console.log(
        `  findings: A=${report.findingsCount.medianA} vs B=${report.findingsCount.medianB} (delta=${report.findingsCount.delta}, noiseFloor=${report.findingsCount.noiseFloor}) -> ${report.findingsCount.verdict}`
      )
      console.log(
        `  duration: A=${report.durationMs.medianA}ms vs B=${report.durationMs.medianB}ms (delta=${report.durationMs.delta}ms, noiseFloor=${report.durationMs.noiseFloor}ms) -> ${report.durationMs.verdict}\n`
      )
    }
    process.exitCode = report.verdict === "regressed" ? 1 : 0
  } else if (cmd === "diff-live") {
    const prodUrl = positional[1]
    const previewUrl = positional[2]
    if (!prodUrl || !previewUrl) {
      usage()
      process.exit(2)
    }
    const diffStart = Date.now()
    const customLayers = await loadCustomLayers(process.cwd())
    const allLayers = [...BUILTIN_LAYERS, ...customLayers]
    const activeLayers = resolveLayers(allLayers, packName ?? "fast", explicitLayers)

    const sweepOne = async (targetUrl) => {
      let collector = null
      const session = await openScoutPage(
        browser,
        targetUrl,
        null,
        Boolean(cdpUrl),
        true,
        async ({ page, cdp }) => {
          collector = attachNetworkCollector(page)
          const caps = new Set(["dom", "fetch", "network", "keyboard", "viewport"])
          if (cdp) caps.add("cdp")
          for (const layer of activeLayers) {
            if (layer.beforeNavigate && layer.needs.every((c) => caps.has(c))) {
              await layer.beforeNavigate({ page, cdp, capabilities: caps }).catch(() => {})
            }
          }
        }
      )
      try {
        await session.page.waitForTimeout(500)
        const caps = new Set(["dom", "fetch", "network", "keyboard", "viewport"])
        if (session.cdp) caps.add("cdp")
        const { findings } = await runLayers(
          activeLayers,
          {
            url: targetUrl,
            page: session.page,
            cdp: session.cdp,
            callTool: session.callTool,
            capabilities: caps,
            networkLog: collector?.networkLog ?? [],
            wsEvents: collector?.wsEvents ?? [],
            consoleLog: collector?.consoleLog ?? [],
            pageErrors: collector?.pageErrors ?? [],
            discoveredActions: []
          },
          []
        )
        return { url: targetUrl, findings, networkLog: collector?.networkLog ?? [] }
      } finally {
        await session.finish()
      }
    }

    const prod1 = await sweepOne(prodUrl)
    const prod2 = await sweepOne(prodUrl)
    const preview = await sweepOne(previewUrl)
    const report = computeDifferentialLiveReport(prod1, prod2, preview, Date.now() - diffStart)
    if (jsonMode) {
      console.log(JSON.stringify(report, null, 2))
    } else {
      console.log("\n" + formatDiffLiveReport(report) + "\n")
    }
    process.exitCode = report.regressions.length > 0 || report.newFailedRequests.length > 0 ? 1 : 0
  } else if (cmd === "selftest") {
    const targetUrl = positional[1]
    if (!targetUrl) {
      usage()
      process.exit(2)
    }
    let collector = null
    const session = await openScoutPage(
      browser,
      targetUrl,
      null,
      Boolean(cdpUrl),
      true,
      async ({ page, cdp }) => {
        collector = attachNetworkCollector(page)
        const caps = new Set(["dom", "fetch", "network", "keyboard", "viewport"])
        if (cdp) caps.add("cdp")
        for (const p of BUILTIN_SELFTEST_PROBES) {
          if (p.layer.beforeNavigate) {
            await p.layer.beforeNavigate({ page, cdp, capabilities: caps }).catch(() => {})
          }
        }
      }
    )
    try {
      await session.page.waitForTimeout(500)
      const caps = new Set(["dom", "fetch", "network", "keyboard", "viewport"])
      if (session.cdp) caps.add("cdp")
      const report = await runSelftest({
        url: targetUrl,
        page: session.page,
        cdp: session.cdp,
        callTool: session.callTool,
        capabilities: caps,
        networkLog: collector?.networkLog ?? [],
        wsEvents: collector?.wsEvents ?? [],
        consoleLog: collector?.consoleLog ?? [],
        pageErrors: collector?.pageErrors ?? [],
        discoveredActions: []
      })
      if (jsonMode) {
        console.log(JSON.stringify(report, null, 2))
      } else {
        console.log("\n" + formatSelftestReport(report) + "\n")
      }
      process.exitCode = report.sensitiveCount === report.totalProbes ? 0 : 1
    } finally {
      await session.finish()
    }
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
