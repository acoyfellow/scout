import { copyFileSync, mkdirSync } from "node:fs"
import path from "node:path"

const root = path.resolve(import.meta.dirname, "..")
const src = path.join(root, "node_modules/everystate/wasm/everystate.wasm")
const destDir = path.join(root, "client/public")
const dest = path.join(destDir, "everystate.wasm")

mkdirSync(destDir, { recursive: true })
copyFileSync(src, dest)
console.log("copied everystate.wasm -> client/public/everystate.wasm")
