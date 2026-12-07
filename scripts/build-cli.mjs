import { chmodSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { build } from "vite"

const ROOT = path.resolve(import.meta.dirname, "..")
const OUT_FILE = path.join(ROOT, "bin/scout.dist.mjs")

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
