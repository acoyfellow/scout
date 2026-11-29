import "./styles.css"
import { BrowserHost } from "@effect/ui/html"
import { Effect, Layer } from "effect"
import { ScoutApp } from "./ScoutApp"

const root = document.getElementById("root")
if (root) {
  const Main = BrowserHost.mount(ScoutApp, {}, root)
  Layer.launch(Main).pipe(Effect.runFork)
}
