import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "..")
const OUT_FILE = path.join(ROOT, "bin/scout.dist.mjs")

let build
try {
  ;({ build } = await import("vite"))
} catch {
  if (existsSync(OUT_FILE)) {
    chmodSync(OUT_FILE, 0o755)
    console.log("Using prebuilt bin/scout.dist.mjs (vite not installed)")
    process.exit(0)
  }
  console.error("vite is required to build bin/scout.dist.mjs")
  process.exit(1)
}

await build({
  configFile: false,
  logLevel: "error",
  resolve: {
    extensions: [".ts", ".mjs", ".js", ".json"]
  },
  build: {
    ssr: path.join(ROOT, "bin/scout.mjs"),
    outDir: path.join(ROOT, "bin"),
    emptyOutDir: false,
    minify: true,
    target: "node20",
    rolldownOptions: {
      external: [/^node:/, "playwright", "everystate"],
      output: {
        format: "es",
        entryFileNames: "scout.dist.mjs"
      }
    }
  }
})

const raw = readFileSync(OUT_FILE, "utf8").replace(/^#!.*\n/, "")
writeFileSync(OUT_FILE, `#!/usr/bin/env node\n${raw}`)
chmodSync(OUT_FILE, 0o755)
console.log(`Built pure-JS CLI bundle -> bin/scout.dist.mjs (${Buffer.byteLength(raw)} bytes)`)
