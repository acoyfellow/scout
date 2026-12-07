export const FPS = 30
export const BPM = 132
export const BEAT = 60 / BPM
export const DURATION = 30

export type SceneId = "lie" | "xray" | "layers" | "selfscan" | "psychosis" | "redemption" | "endcard"

export interface Scene {
  readonly id: SceneId
  readonly start: number
  readonly end: number
}

export const SCENES: readonly Scene[] = [
  { id: "lie", start: 0, end: 3.6 },
  { id: "xray", start: 3.6, end: 8.6 },
  { id: "layers", start: 8.6, end: 13.6 },
  { id: "selfscan", start: 13.6, end: 18.2 },
  { id: "psychosis", start: 18.2, end: 23.0 },
  { id: "redemption", start: 23.0, end: 26.8 },
  { id: "endcard", start: 26.8, end: 30.0 }
]

export const LIE_SLAM_AT = 2.15
export const LIE_SUB_AT = 2.9

export const XRAY_HITS = [4.3, 5.4, 6.45, 7.45] as const

export const LAYER_NAMES = [
  { id: "cdp:coverage", metric: "285KB · 0% unused", badge: "PASS" },
  { id: "net:hygiene", metric: "17 reqs · 0 failed", badge: "PASS" },
  { id: "ui:matrix", metric: "1280px ↔ 390px · +0px", badge: "PASS" },
  { id: "a11y:wcag", metric: "lang=en · 27 btns ok", badge: "PASS" },
  { id: "sec:hygiene", metric: "CSP + nosniff", badge: "PASS" },
  { id: "sec:taint", metric: "187 nodes · 0 inject", badge: "PASS" },
  { id: "mem:leaks", metric: "450ms idle · 0/sec", badge: "PASS" },
  { id: "state:roundtrip", metric: "bfcache eligible", badge: "PASS" }
] as const

export const LAYER_START = 8.9
export const LAYER_GAP = 0.48

export const SELF_B_AT = 15.1
export const SELF_A_AT = 16.55

export const SHRINK_HITS = [20.6, 21.15, 21.65, 22.15] as const

export const REDEEM_PASS_AT = 24.95
export const CHIME_NOTES = [523.25, 659.25, 783.99, 1046.5, 1318.51] as const

export const ENDCARD_TYPE_AT = 27.35
export const ENDCARD_URL = "scout.customer0.dev"
