import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "..")
const tmp = mkdtempSync(path.join(os.tmpdir(), "scout-pack-"))

try {
  const tgzName = execFileSync("npm", ["pack", "--pack-destination", tmp, "--silent"], {
    cwd: ROOT,
    encoding: "utf8"
  })
    .trim()
    .split("\n")
    .pop()

  const tgzPath = path.join(tmp, tgzName)
  execFileSync("tar", ["-xzf", tgzPath, "-C", tmp])

  const helpOut = execFileSync("node", [path.join(tmp, "package/bin/scout.dist.mjs"), "--help"], {
    cwd: tmp,
    encoding: "utf8"
  })
  if (!helpOut.includes("scout")) {
    throw new Error("Packaged CLI did not render usage banner")
  }
  console.log(`verify-pack OK: ${tgzName} (${helpOut.split("\n").length} usage lines)`)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
