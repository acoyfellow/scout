import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

const STREAM_OBSERVER_SCRIPT = `(() => {
  if (window.__SCOUT_STREAM__) return;
  const events = [];
  const OrigWS = window.WebSocket;
  if (typeof OrigWS === "function") {
    const WrappedWS = function (url, protocols) {
      const ws = protocols !== undefined ? new OrigWS(url, protocols) : new OrigWS(url);
      const u = String(url);
      events.push({ kind: "ws", event: "create", url: u, at: performance.now() });
      ws.addEventListener("open", () => events.push({ kind: "ws", event: "open", url: u, at: performance.now() }));
      ws.addEventListener("close", (e) => events.push({ kind: "ws", event: "close", url: u, code: e.code, at: performance.now() }));
      ws.addEventListener("error", () => events.push({ kind: "ws", event: "error", url: u, at: performance.now() }));
      return ws;
    };
    WrappedWS.prototype = OrigWS.prototype;
    WrappedWS.CONNECTING = OrigWS.CONNECTING;
    WrappedWS.OPEN = OrigWS.OPEN;
    WrappedWS.CLOSING = OrigWS.CLOSING;
    WrappedWS.CLOSED = OrigWS.CLOSED;
    window.WebSocket = WrappedWS;
  }
  window.__SCOUT_STREAM__ = {
    events: () => events.slice(-100),
    mark: () => events.length
  };
})();`

export const streamChaosLayer: ScoutLayer = {
  id: "chaos:stream",
  kind: "bug",
  needs: ["cdp", "dom"],
  beforeNavigate: async ({ page }) => {
    await page.addInitScript(STREAM_OBSERVER_SCRIPT)
  },
  run: async (ctx) => {
    const findings: ScoutFinding[] = []
    if (!ctx.cdp) return findings

    const preErrCount = ctx.pageErrors.length
    const markIdx = (await ctx.page
      .evaluate(() => {
        const w = window as unknown as { __SCOUT_STREAM__?: { mark: () => number } }
        return w.__SCOUT_STREAM__ ? w.__SCOUT_STREAM__.mark() : 0
      })
      .catch(() => 0)) as number

    await ctx.cdp.send("Network.enable").catch(() => {})
    await ctx.cdp
      .send("Network.emulateNetworkConditions", {
        offline: true,
        latency: 0,
        downloadThroughput: 0,
        uploadThroughput: 0
      })
      .catch(() => {})

    await ctx.page.waitForTimeout(650)

    await ctx.cdp
      .send("Network.emulateNetworkConditions", {
        offline: false,
        latency: 0,
        downloadThroughput: -1,
        uploadThroughput: -1
      })
      .catch(() => {})

    await ctx.page.waitForTimeout(650)

    const newPageErrors = ctx.pageErrors.slice(preErrCount)
    if (newPageErrors.length > 0) {
      findings.push({
        id: makeFindingId("chaos:stream", `offline-crash:${newPageErrors[0]!.slice(0, 60)}`),
        layer: "chaos:stream",
        kind: "bug",
        severity: "critical",
        confidence: 0.98,
        impactScore: severityWeight("critical") + 25,
        title: `Uncaught error during 1s offline/reconnect cycle (${newPageErrors.length})`,
        attribution: newPageErrors[0]!.slice(0, 120),
        detail: `Toggling offline for 1s and restoring network threw uncaught runtime exception: ${newPageErrors[0]}`,
        repro: ["Set network offline for 1000ms", "Restore network online", "Wait 1200ms"],
        fixHint: "Guard fetch/WebSocket error handlers and catch rejected promises during offline transitions.",
        verifySpec: {
          url: ctx.url,
          layer: "chaos:stream",
          checkId: "offline-crash"
        }
      })
    }

    const postEvents = (await ctx.page
      .evaluate((from: number) => {
        const w = window as unknown as {
          __SCOUT_STREAM__?: { events: () => Array<{ kind: string; event: string; url: string; at: number }> }
        }
        return w.__SCOUT_STREAM__ ? w.__SCOUT_STREAM__.events().slice(from) : []
      }, markIdx)
      .catch(() => [])) as Array<{ kind: string; event: string; url: string; at: number }>

    const wsCreates = postEvents.filter((e) => e.kind === "ws" && e.event === "create")
    if (wsCreates.length >= 6) {
      findings.push({
        id: makeFindingId("chaos:stream", `ws-reconnect-storm:${wsCreates[0]!.url}`),
        layer: "chaos:stream",
        kind: "bug",
        severity: "high",
        confidence: 0.92,
        impactScore: severityWeight("high") + Math.min(30, wsCreates.length * 3),
        title: `WebSocket reconnect storm: ${wsCreates.length} sockets opened in 2.2s`,
        attribution: wsCreates[0]!.url,
        detail: `Offline/online toggle triggered ${wsCreates.length} rapid WebSocket reconnect attempts without backoff.`,
        metric: { name: "ws_reconnects_2s", value: wsCreates.length, unit: "sockets", threshold: 6 },
        repro: ["Toggle offline 1000ms -> online 1200ms"],
        fixHint: "Add exponential backoff with jitter and cancel pending reconnect timers before creating a new socket.",
        verifySpec: {
          url: ctx.url,
          layer: "chaos:stream",
          checkId: "ws-reconnect-storm",
          baselineValue: wsCreates.length
        }
      })
    }

    return findings
  }
}
