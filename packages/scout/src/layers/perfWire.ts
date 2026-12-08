import { makeFindingId, severityWeight, shortUrl, type ScoutFinding, type ScoutLayer } from "./types.ts"

interface WireProbeState {
  rxFrames: number
  txFrames: number
  rxBytes: number
  txBytes: number
  maxFrameBytes: number
  maxFrameUrl: string
  startedAt: number
  endpoints: Record<string, { frames: number; bytes: number }>
}

const wireStateByPage = new WeakMap<object, WireProbeState>()

const ensureWireState = (page: object): WireProbeState => {
  let state = wireStateByPage.get(page)
  if (!state) {
    state = {
      rxFrames: 0,
      txFrames: 0,
      rxBytes: 0,
      txBytes: 0,
      maxFrameBytes: 0,
      maxFrameUrl: "",
      startedAt: Date.now(),
      endpoints: {}
    }
    wireStateByPage.set(page, state)
  }
  return state
}

const recordFrame = (state: WireProbeState, dir: "rx" | "tx", bytes: number, url: string) => {
  if (dir === "rx") {
    state.rxFrames += 1
    state.rxBytes += bytes
  } else {
    state.txFrames += 1
    state.txBytes += bytes
  }
  if (bytes > state.maxFrameBytes) {
    state.maxFrameBytes = bytes
    state.maxFrameUrl = url
  }
  const key = shortUrl(url || "stream")
  const bucket = state.endpoints[key] ?? { frames: 0, bytes: 0 }
  bucket.frames += 1
  bucket.bytes += bytes
  state.endpoints[key] = bucket
}

export const perfWireLayer: ScoutLayer = {
  id: "perf:wire",
  kind: "perf",
  needs: ["network"],
  beforeNavigate: async ({ page, cdp }) => {
    const state = ensureWireState(page)
    state.startedAt = Date.now()
    const wsUrlById = new Map<string, string>()

    if (cdp) {
      await cdp.send("Network.enable").catch(() => {})
      cdp.on("Network.webSocketCreated", (ev: any) => {
        wsUrlById.set(String(ev.requestId ?? ""), String(ev.url ?? "ws"))
      })
      cdp.on("Network.webSocketFrameReceived", (ev: any) => {
        const payload = String(ev.response?.payloadData ?? "")
        const url = wsUrlById.get(String(ev.requestId ?? "")) ?? "ws"
        recordFrame(state, "rx", Buffer.byteLength(payload, "utf8"), url)
      })
      cdp.on("Network.webSocketFrameSent", (ev: any) => {
        const payload = String(ev.response?.payloadData ?? "")
        const url = wsUrlById.get(String(ev.requestId ?? "")) ?? "ws"
        recordFrame(state, "tx", Buffer.byteLength(payload, "utf8"), url)
      })
      cdp.on("Network.requestWillBeSent", (ev: any) => {
        const postData = typeof ev.request?.postData === "string" ? ev.request.postData : ""
        if (postData.length > 0) {
          recordFrame(state, "tx", Buffer.byteLength(postData, "utf8"), String(ev.request?.url ?? "post"))
        }
      })
    }

    await page
      .addInitScript(() => {
        const w = window as unknown as {
          __SCOUT_SSE__?: {
            frames: number
            bytes: number
            maxBytes: number
            maxUrl: string
            startedAt: number
            endpoints: Record<string, { frames: number; bytes: number }>
          }
        }
        if (w.__SCOUT_SSE__) return
        const sse = {
          frames: 0,
          bytes: 0,
          maxBytes: 0,
          maxUrl: "",
          startedAt: Date.now(),
          endpoints: {} as Record<string, { frames: number; bytes: number }>
        }
        w.__SCOUT_SSE__ = sse
        const OrigES = window.EventSource
        if (typeof OrigES === "function") {
          const WrappedES = function (this: unknown, url: string | URL, init?: EventSourceInit) {
            const es = new OrigES(url, init)
            const u = String(url)
            es.addEventListener("message", (ev: MessageEvent) => {
              const len = typeof ev.data === "string" ? ev.data.length : 0
              sse.frames += 1
              sse.bytes += len
              if (len > sse.maxBytes) {
                sse.maxBytes = len
                sse.maxUrl = u
              }
              const b = sse.endpoints[u] ?? { frames: 0, bytes: 0 }
              b.frames += 1
              b.bytes += len
              sse.endpoints[u] = b
            })
            return es
          } as unknown as typeof EventSource
          WrappedES.prototype = OrigES.prototype
          Object.assign(WrappedES, OrigES)
          window.EventSource = WrappedES
        }
      })
      .catch(() => {})
  },
  run: async (ctx) => {
    const findings: ScoutFinding[] = []
    const state = ensureWireState(ctx.page)

    const beforeCdpFrames = state.rxFrames + state.txFrames
    const beforeCdpBytes = state.rxBytes + state.txBytes
    const beforeSse = (await ctx.page
      .evaluate(() => {
        const s = (window as unknown as { __SCOUT_SSE__?: { frames: number; bytes: number; maxBytes: number; maxUrl: string } }).__SCOUT_SSE__
        return s ? { frames: s.frames, bytes: s.bytes, maxBytes: s.maxBytes, maxUrl: s.maxUrl } : { frames: 0, bytes: 0, maxBytes: 0, maxUrl: "" }
      })
      .catch(() => ({ frames: 0, bytes: 0, maxBytes: 0, maxUrl: "" }))) as {
      frames: number
      bytes: number
      maxBytes: number
      maxUrl: string
    }

    const sampleMs = 1100
    await ctx.page.waitForTimeout(sampleMs)

    const afterSse = (await ctx.page
      .evaluate(() => {
        const s = (window as unknown as { __SCOUT_SSE__?: { frames: number; bytes: number; maxBytes: number; maxUrl: string; endpoints: Record<string, { frames: number; bytes: number }> } }).__SCOUT_SSE__
        return s
          ? { frames: s.frames, bytes: s.bytes, maxBytes: s.maxBytes, maxUrl: s.maxUrl, endpoints: s.endpoints }
          : { frames: 0, bytes: 0, maxBytes: 0, maxUrl: "", endpoints: {} }
      })
      .catch(() => ({ frames: 0, bytes: 0, maxBytes: 0, maxUrl: "", endpoints: {} }))) as {
      frames: number
      bytes: number
      maxBytes: number
      maxUrl: string
      endpoints: Record<string, { frames: number; bytes: number }>
    }

    const deltaFrames = state.rxFrames + state.txFrames - beforeCdpFrames + (afterSse.frames - beforeSse.frames)
    const deltaBytes = state.rxBytes + state.txBytes - beforeCdpBytes + (afterSse.bytes - beforeSse.bytes)
    const totalFrames = state.rxFrames + state.txFrames + afterSse.frames
    const totalBytes = state.rxBytes + state.txBytes + afterSse.bytes
    const elapsedMs = Math.max(1000, Date.now() - state.startedAt)
    const windowFps = (deltaFrames * 1000) / sampleMs
    const totalFps = (totalFrames * 1000) / elapsedMs
    const framesPerSec = Number(Math.max(windowFps, totalFps).toFixed(1))
    const windowKbps = (deltaBytes / 1024) * (1000 / sampleMs)
    const totalKbps = (totalBytes / 1024) * (1000 / elapsedMs)
    const kbPerSec = Number(Math.max(windowKbps, totalKbps).toFixed(1))

    if (framesPerSec >= 20 || kbPerSec >= 120 || totalFrames >= 45) {
      const topSse = Object.entries(afterSse.endpoints).sort((a, b) => b[1].frames - a[1].frames)[0]
      const topCdp = Object.entries(state.endpoints).sort((a, b) => b[1].frames - a[1].frames)[0]
      const culprit = topSse?.[0] ?? topCdp?.[0] ?? "realtime-stream"
      const severity = framesPerSec >= 40 || kbPerSec >= 250 ? "high" : "medium"
      findings.push({
        id: makeFindingId("perf:wire", `chatter-storm:${shortUrl(culprit)}`),
        layer: "perf:wire",
        kind: "perf",
        severity,
        confidence: 0.95,
        impactScore: Math.round(severityWeight(severity) + Math.min(45, framesPerSec)),
        title: `Realtime wire chatter storm: ${framesPerSec} frames/s (${kbPerSec} KB/s) on ${shortUrl(culprit)}`,
        attribution: shortUrl(culprit),
        detail: `Observed ${deltaFrames} WS/SSE/TX frames (${Number((deltaBytes / 1024).toFixed(1))}KB) during a ${sampleMs}ms idle window on ${shortUrl(culprit)}.`,
        metric: { name: "wire_frames_per_sec", value: framesPerSec, unit: "frames/s", threshold: 20 },
        fixHint: `Batch or coalesce high-frequency updates on ${shortUrl(culprit)} and avoid echoing unchanged state frames.`,
        verifySpec: {
          url: ctx.url,
          layer: "perf:wire",
          checkId: `chatter-storm:${shortUrl(culprit)}`,
          baselineValue: framesPerSec
        }
      })
    }

    const peakBytes = Math.max(state.maxFrameBytes, afterSse.maxBytes)
    const peakUrl = state.maxFrameBytes >= afterSse.maxBytes ? state.maxFrameUrl : afterSse.maxUrl
    if (peakBytes >= 256 * 1024) {
      const peakKb = Number((peakBytes / 1024).toFixed(1))
      findings.push({
        id: makeFindingId("perf:wire", `oversized-frame:${shortUrl(peakUrl)}`),
        layer: "perf:wire",
        kind: "perf",
        severity: peakKb >= 512 ? "high" : "medium",
        confidence: 0.93,
        impactScore: Math.round(severityWeight(peakKb >= 512 ? "high" : "medium") + Math.min(35, peakKb / 20)),
        title: `Oversized wire payload: ${peakKb}KB single WS/SSE/POST frame on ${shortUrl(peakUrl)}`,
        attribution: shortUrl(peakUrl),
        detail: `Single realtime or TX payload reached ${peakKb}KB (threshold 256KB) on ${shortUrl(peakUrl)}.`,
        metric: { name: "wire_max_frame_kb", value: peakKb, unit: "KB", threshold: 256 },
        fixHint: `Paginate or stream incremental deltas instead of sending ${peakKb}KB snapshots in one frame.`,
        verifySpec: {
          url: ctx.url,
          layer: "perf:wire",
          checkId: `oversized-frame:${shortUrl(peakUrl)}`,
          baselineValue: peakKb
        }
      })
    }

    return findings
  }
}
