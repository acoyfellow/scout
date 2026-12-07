import { execFileSync } from "node:child_process"
import { mkdirSync, readdirSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { DURATION, FPS } from "./cues.ts"

const require = createRequire(import.meta.url)
const { chromium } = require("/Users/jcoeyman/cloudflare/do/node_modules/playwright/index.js")

const cacheDir = path.join(os.homedir(), "Library/Caches/ms-playwright")
const dirName = readdirSync(cacheDir).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse()[0]
const executablePath = path.join(cacheDir, dirName, "chrome-headless-shell-mac-arm64/chrome-headless-shell")

const ROOT = new URL(".", import.meta.url).pathname
const FRAMES = `${ROOT}out/frames`
const WAV = `${ROOT}out/scout.wav`
const MP4 = `${ROOT}out/scout-unhinged.mp4`

rmSync(FRAMES, { recursive: true, force: true })
mkdirSync(FRAMES, { recursive: true })

const browser = await chromium.launch({ headless: true, executablePath })
const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
await page.goto(`file://${ROOT}reel.html`, { waitUntil: "networkidle" })
await page.waitForFunction(() => Boolean((window as unknown as { __ready?: boolean }).__ready), null, { timeout: 15_000 })

const total = DURATION * FPS
for (let f = 0; f < total; f++) {
  await page.evaluate((t) => (window as unknown as { __seek: (sec: number) => void }).__seek(t), f / FPS)
  await page.screenshot({ path: `${FRAMES}/${String(f).padStart(5, "0")}.png` })
}
await browser.close()

execFileSync(
  "ffmpeg",
  [
    "-y",
    "-loglevel",
    "error",
    "-framerate",
    String(FPS),
    "-i",
    `${FRAMES}/%05d.png`,
    "-i",
    WAV,
    "-vf",
    "scale=1920:1080:flags=lanczos",
    "-c:v",
    "libx264",
    "-preset",
    "slow",
    "-crf",
    "16",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-b:a",
    "192k",
    "-shortest",
    "-movflags",
    "+faststart",
    MP4
  ],
  { stdio: "inherit" }
)

console.log(`wrote ${MP4} (${total} frames, ${DURATION}s @ ${FPS}fps)`)
