import "./styles.css"
import { BrowserHost } from "@effect/ui/html"
import { Effect, Layer } from "effect"
import { ScoutApp } from "./ScoutApp"

const root = document.getElementById("root")
if (root) {
  const Main = BrowserHost.mount(ScoutApp, {}, root)
  Layer.launch(Main).pipe(Effect.runFork)
}

if (typeof window !== "undefined" && "serviceWorker" in navigator) {
  const isSecure = location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1"
  if (isSecure) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {})
    })
  }
}
