import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import { LAYER_CATALOG } from "../packages/scout/src/layers/catalog.ts"

const ROOT = path.resolve(import.meta.dirname, "..")
const count = LAYER_CATALOG.length

const skillPath = path.join(ROOT, "client/public/SKILL.md")
const skillLines = LAYER_CATALOG.map((l, i) => `${i + 1}. **\`${l.id}\`** -- ${l.summary}`).join("\n")
const skillNext = readFileSync(skillPath, "utf8").replace(
  /## All \d+ Built-in Layers[\s\S]*?(?=\n## )/,
  `## All ${count} Built-in Layers\n\n${skillLines}\n`
)
writeFileSync(skillPath, skillNext)

const llmsPath = path.join(ROOT, "client/public/llms.txt")
const llmsSections = LAYER_CATALOG.map(
  (l, i) => `### ${i + 1}. \`${l.id}\` (${l.plane} | ${l.packs.map((p) => `\`${p}\``).join(", ")})\n${l.summary}`
).join("\n\n")
const llmsNext = readFileSync(llmsPath, "utf8")
  .replace(/all \d+ built-in layers/gi, `all ${count} built-in layers`)
  .replace(/## Built-in Layers \(\d+\)[\s\S]*?(?=\n## )/, `## Built-in Layers (${count})\n\n${llmsSections}\n`)
writeFileSync(llmsPath, llmsNext)

console.log(`Synced SKILL.md and llms.txt to ${count} canonical layers from catalog.ts`)
