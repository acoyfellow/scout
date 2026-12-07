import { mkdirSync, readdirSync } from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"

const require = createRequire(import.meta.url)
const { chromium } = require("/Users/jcoeyman/cloudflare/do/node_modules/playwright/index.js")
const cacheDir = path.join(os.homedir(), "Library/Caches/ms-playwright")
const d = readdirSync(cacheDir).filter((x) => x.startsWith("chromium_headless_shell-")).sort().reverse()[0]
const executablePath = path.join(cacheDir, d, "chrome-headless-shell-mac-arm64/chrome-headless-shell")

const outDir = new URL("./assets", import.meta.url).pathname
mkdirSync(outDir, { recursive: true })

const browser = await chromium.launch({ headless: true, executablePath })
const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })

await page.goto("https://scout.customer0.dev/", { waitUntil: "networkidle" })
await page.waitForTimeout(300)
await page.screenshot({ path: `${outDir}/home.jpg`, type: "jpeg", quality: 92 })

const demo = page.locator("section").nth(1)
await demo.scrollIntoViewIfNeeded()
await page.waitForTimeout(200)
await page.screenshot({ path: `${outDir}/acme.jpg`, type: "jpeg", quality: 92 })

await page.goto("https://scout.customer0.dev/r/scout.customer0.dev", { waitUntil: "networkidle" })
await page.waitForTimeout(300)
await page.screenshot({ path: `${outDir}/report-self.jpg`, type: "jpeg", quality: 92 })
await page.evaluate(() => window.scrollTo(0, 520))
await page.waitForTimeout(150)
await page.screenshot({ path: `${outDir}/report-layers.jpg`, type: "jpeg", quality: 92 })

await page.goto("https://scout.customer0.dev/r/coey.dev", { waitUntil: "networkidle" })
await page.waitForTimeout(250)
await page.screenshot({ path: `${outDir}/report-coey.jpg`, type: "jpeg", quality: 90 })

await page.goto("https://scout.customer0.dev/r/linear.app", { waitUntil: "networkidle" })
await page.waitForTimeout(250)
await page.screenshot({ path: `${outDir}/report-linear.jpg`, type: "jpeg", quality: 90 })

await browser.close()
console.log("captured 6 real screenshots -> video/assets/")
