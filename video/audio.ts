import { mkdirSync, writeFileSync } from "node:fs"
import { DURATION } from "./cues.ts"

const RATE = 48_000
const L = new Float32Array(RATE * DURATION)
const Rt = new Float32Array(RATE * DURATION)

type Voice = (t: number) => number

function add(at: number, seconds: number, voice: Voice, gain: number, pan = 0): void {
  const start = Math.floor(at * RATE)
  const len = Math.floor(seconds * RATE)
  const lg = gain * Math.min(1, 1 - pan)
  const rg = gain * Math.min(1, 1 + pan)
  for (let i = 0; i < len && start + i < L.length; i++) {
    if (start + i < 0) continue
    const v = voice(i / RATE)
    L[start + i]! += v * lg
    Rt[start + i]! += v * rg
  }
}

const pulse = (hz: number, duty: number, t: number): number => {
  const phase = (hz * t) % 1
  return phase < duty ? 1 : -1
}

const tri4bit = (hz: number, t: number): number => {
  const p = (hz * t) % 1
  const raw = p < 0.5 ? p * 4 - 1 : 3 - p * 4
  return Math.round(raw * 7.5) / 7.5
}

const quantVol = (v: number): number => Math.floor(Math.max(0, Math.min(1, v)) * 15) / 15

const lfsrTable = new Float32Array(32768)
{
  let reg = 1
  for (let i = 0; i < lfsrTable.length; i++) {
    const bit = (reg & 1) ^ ((reg >> 1) & 1)
    reg = (reg >> 1) | (bit << 14)
    lfsrTable[i] = (reg & 1) ? 1 : -1
  }
}

const lfsrShort = new Float32Array(93)
{
  let reg = 1
  for (let i = 0; i < lfsrShort.length; i++) {
    const bit = (reg & 1) ^ ((reg >> 6) & 1)
    reg = (reg >> 1) | (bit << 14)
    lfsrShort[i] = (reg & 1) ? 1 : -1
  }
}

const nesNoise = (clockHz: number, periodic: boolean, t: number): number => {
  const idx = Math.floor(t * clockHz)
  if (periodic) return lfsrShort[idx % lfsrShort.length]!
  return lfsrTable[idx % lfsrTable.length]!
}

const midiHz = (m: number): number => 440 * Math.pow(2, (m - 69) / 12)

const lavenderNote = (hz: number, dur: number, duty = 0.125): Voice => (t) => {
  const env = quantVol(Math.pow(Math.max(0, 1 - t / dur), 1.45))
  const vib = 1 + 0.003 * Math.sin(2 * Math.PI * 5.2 * t)
  return pulse(hz * vib, duty, t) * env
}

const nesDrop: Voice = (t) => {
  const hz = 840 * Math.exp(-t * 9.5) + 48
  const p = pulse(hz, 0.25, t) * quantVol(Math.exp(-t * 2.8))
  const n = nesNoise(9000 * Math.exp(-t * 4) + 1200, false, t) * quantVol(Math.exp(-t * 5.5)) * 0.65
  return p * 0.7 + n * 0.55
}

const nesDamage: Voice = (t) => {
  const stepHz = t < 0.045 ? 622 : t < 0.09 ? 440 : 293.66
  const p = pulse(stepHz, 0.25, t) * quantVol(1 - t / 0.17)
  const n = nesNoise(6400, true, t) * quantVol(1 - t / 0.14) * 0.45
  return p * 0.75 + n * 0.45
}

const rpgBlip = (hz: number): Voice => (t) =>
  pulse(hz, 0.125, t) * quantVol(Math.max(0, 1 - t / 0.042))

const cartTilt: Voice = (t) => {
  const slot = Math.floor(t * 48)
  const freqs = [185, 932, 311, 1480, 110, 622, 1244, 233]
  const hz = freqs[(slot * 5 + 3) % freqs.length]!
  const p1 = pulse(hz, 0.125, t)
  const p2 = pulse(hz * 1.414, 0.25, t)
  const nz = nesNoise(5200 + (slot % 4) * 2800, true, t)
  const env = quantVol(Math.max(0, 1 - t / 0.42))
  return (p1 * 0.45 + p2 * 0.35 + nz * 0.4) * env
}

const lavSeq = [72, 79, 71, 78, 72, 79, 71, 78]
for (let i = 0; i < lavSeq.length; i++) {
  const at = 0.08 + i * 0.36
  if (at >= 2.95) break
  const hz = midiHz(lavSeq[i]!)
  add(at, 0.34, lavenderNote(hz, 0.34, 0.125), 0.22, -0.25)
  add(at + 0.03, 0.32, lavenderNote(hz * 1.006, 0.32, 0.25), 0.11, 0.28)
}

add(3.05, 0.65, nesDrop, 0.62)
add(3.05, 0.9, (t) => tri4bit(69.3 * Math.exp(-t * 0.35), t) * (t < 0.85 ? 1 : 0), 0.48)

const bassLine = [50, 51, 50, 44, 50, 51, 56, 44]
const stalkStep = 0.275
let sIdx = 0
for (let t = 4.4; t < 10.95; t += stalkStep, sIdx++) {
  const prog = (t - 4.4) / 6.55
  const note = bassLine[sIdx % bassLine.length]!
  add(t, stalkStep * 0.88, (u) => tri4bit(midiHz(note - 12), u), 0.44)

  if (sIdx % 2 === 0) {
    const leadMidi = [62, 68, 63, 68, 62, 69, 63, 62][(sIdx / 2) % 8]!
    add(t, stalkStep * 1.4, lavenderNote(midiHz(leadMidi), stalkStep * 1.4, 0.25), 0.17, -0.3)
  }

  const subCount = prog < 0.45 ? 1 : prog < 0.78 ? 2 : 4
  for (let k = 0; k < subCount; k++) {
    const arpMidi = [74, 75, 80, 81][(sIdx + k) % 4]!
    add(t + (k * stalkStep) / subCount, stalkStep / subCount, lavenderNote(midiHz(arpMidi), stalkStep / subCount, 0.125), 0.1 + prog * 0.09, 0.35)
  }

  if (sIdx % 4 === 2) {
    add(t, 0.06, (u) => nesNoise(7800, false, u) * quantVol(1 - u / 0.06), 0.12, 0.15)
  }
}

for (const at of [5.2, 6.8, 8.4, 9.8]) {
  add(at, 0.17, nesDamage, 0.42, -0.15)
}

add(11.0, 3.55, (t) => (pulse(midiHz(69), 0.125, t) * 0.5 + pulse(midiHz(69) + 4.2, 0.125, t) * 0.5) * 0.5, 0.14, -0.35)
add(11.0, 3.55, (t) => tri4bit(midiHz(38), t), 0.28)
for (let i = 0; i < 28; i++) {
  const at = 11.1 + i * 0.115
  if (at > 14.3) break
  add(at, 0.042, rpgBlip(i % 7 === 0 ? 520 : 440), 0.15, (i % 2 === 0 ? -0.1 : 0.1))
}
add(12.25, 0.17, nesDamage, 0.38)

add(14.55, 0.44, cartTilt, 0.58)
add(14.98, 3.0, (t) => (pulse(midiHz(70), 0.125, t) * 0.5 + pulse(midiHz(70) + 5.8, 0.125, t) * 0.5) * 0.55, 0.16, 0.35)
add(14.98, 3.0, (t) => tri4bit(midiHz(37), t), 0.32)
for (let i = 0; i < 24; i++) {
  const at = 15.05 + i * 0.105
  if (at > 17.7) break
  add(at, 0.042, rpgBlip(i % 5 === 0 ? 622 : 494), 0.17)
}
add(16.85, 0.17, nesDamage, 0.46)

let gt = 18.0
let gStep = 0
while (gt < 23.16) {
  const p = (gt - 18.0) / 5.16
  const dur = Math.max(0.036, 0.165 - p * 0.128)
  const arpNote = [62, 68, 74, 75, 80, 86, 87, 92][gStep % 8]!
  const bassNote = gStep % 4 < 2 ? 38 : 44
  add(gt, dur, (u) => pulse(midiHz(arpNote), gStep % 2 === 0 ? 0.125 : 0.25, u) * quantVol(0.85), 0.2 + p * 0.08, gStep % 2 === 0 ? -0.45 : 0.45)
  add(gt, dur, (u) => tri4bit(midiHz(bassNote), u), 0.36)
  add(gt, dur * 0.75, (u) => nesNoise(1800 + p * 9500 + (gStep % 5) * 700, true, u) * quantVol(0.45 + p * 0.45), 0.16 + p * 0.14, Math.sin(gStep) * 0.5)
  if (p > 0.65 && gStep % 5 === 0) {
    add(gt, 0.09, cartTilt, 0.26)
  }
  gt += dur
  gStep++
}

add(23.17, 0.025, (t) => nesNoise(14000, false, t) * quantVol(1 - t / 0.025), 0.45)

for (let i = 0; i < 15; i++) {
  add(24.2 + i * 0.058, 0.04, rpgBlip(392), 0.14)
}

const winNotes = [62, 69, 74, 78]
for (let i = 0; i < winNotes.length; i++) {
  const at = 25.25 + i * 0.13
  const dur = i === winNotes.length - 1 ? 1.55 : 0.16
  add(at, dur, lavenderNote(midiHz(winNotes[i]!), dur, 0.25), 0.24, (i - 1.5) * 0.18)
}
add(25.25, 4.4, (t) => tri4bit(midiHz(50), t) * Math.min(1, (4.4 - t) / 0.8), 0.3)
add(26.95, 2.7, lavenderNote(midiHz(69), 2.7, 0.125), 0.13, -0.2)
add(26.95, 2.7, lavenderNote(midiHz(74), 2.7, 0.25), 0.11, 0.2)

const pcm = new Int16Array(L.length * 2)
for (let i = 0; i < L.length; i++) {
  const t = i / RATE
  if (t >= 23.22 && t < 24.12) {
    pcm[i * 2] = 0
    pcm[i * 2 + 1] = 0
    continue
  }
  const fadeOut = i > L.length - RATE * 0.45 ? (L.length - i) / (RATE * 0.45) : 1
  const l = Math.tanh(L[i]! * 1.05) * fadeOut
  const r = Math.tanh(Rt[i]! * 1.05) * fadeOut
  pcm[i * 2] = Math.max(-32767, Math.min(32767, Math.round(l * 31000)))
  pcm[i * 2 + 1] = Math.max(-32767, Math.min(32767, Math.round(r * 31000)))
}

const outDir = new URL("./out", import.meta.url).pathname
mkdirSync(outDir, { recursive: true })
const wavPath = `${outDir}/scout.wav`
const dataBytes = pcm.byteLength
const header = Buffer.alloc(44)
header.write("RIFF", 0)
header.writeUInt32LE(36 + dataBytes, 4)
header.write("WAVEfmt ", 8)
header.writeUInt32LE(16, 16)
header.writeUInt16LE(1, 20)
header.writeUInt16LE(2, 22)
header.writeUInt32LE(RATE, 24)
header.writeUInt32LE(RATE * 4, 28)
header.writeUInt16LE(4, 32)
header.writeUInt16LE(16, 34)
header.write("data", 36)
header.writeUInt32LE(dataBytes, 40)

writeFileSync(wavPath, Buffer.concat([header, Buffer.from(pcm.buffer)]))
console.log(`wrote ${wavPath} (authentic NES 2A03 5-channel horror chip score)`)
