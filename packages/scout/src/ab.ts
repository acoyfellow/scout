import os from "node:os"

export interface AbSample {
  readonly round: number
  readonly side: "A" | "B"
  readonly url: string
  readonly durationMs: number
  readonly findingsCount: number
  readonly loadAvg1m: number
  readonly eventLoopLagMs: number
  readonly noisy: boolean
}

export interface AbMetricSummary {
  readonly medianA: number
  readonly medianB: number
  readonly madA: number
  readonly madB: number
  readonly noiseFloor: number
  readonly delta: number
  readonly verdict: "improved" | "regressed" | "noise"
}

export interface AbReport {
  readonly urlA: string
  readonly urlB: string
  readonly pairs: number
  readonly schedule: readonly ("A" | "B")[]
  readonly noisyRounds: number
  readonly samples: readonly AbSample[]
  readonly durationMs: AbMetricSummary
  readonly findingsCount: AbMetricSummary
  readonly verdict: "improved" | "regressed" | "noise"
}

const median = (nums: readonly number[]): number => {
  if (nums.length === 0) return 0
  const sorted = [...nums].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

const mad = (nums: readonly number[], med: number): number =>
  median(nums.map((n) => Math.abs(n - med)))

export const summarizeAbMetric = (
  valuesA: readonly number[],
  valuesB: readonly number[],
  minAbsDelta: number
): AbMetricSummary => {
  const medA = Number(median(valuesA).toFixed(1))
  const medB = Number(median(valuesB).toFixed(1))
  const madA = Number(mad(valuesA, medA).toFixed(1))
  const madB = Number(mad(valuesB, medB).toFixed(1))
  const noiseFloor = Number(Math.max(minAbsDelta, 2.5 * Math.max(madA, madB)).toFixed(1))
  const delta = Number((medB - medA).toFixed(1))
  const verdict =
    delta > noiseFloor ? "regressed" : delta < -noiseFloor ? "improved" : "noise"
  return { medianA: medA, medianB: medB, madA, madB, noiseFloor, delta, verdict }
}

export const measureEventLoopLagMs = (): Promise<number> =>
  new Promise((resolve) => {
    const start = performance.now()
    setTimeout(() => {
      resolve(Math.max(0, Math.round(performance.now() - start - 20)))
    }, 20)
  })

export const buildAlternatingSchedule = (pairs: number): readonly ("A" | "B")[] => {
  const out: ("A" | "B")[] = []
  for (let i = 0; i < Math.max(1, pairs); i++) {
    if (i % 2 === 0) out.push("A", "B")
    else out.push("B", "A")
  }
  return out
}

export const runAlternatingAb = async (
  urlA: string,
  urlB: string,
  runner: (url: string) => Promise<{ readonly durationMs: number; readonly findingsCount: number }>,
  opts: { readonly pairs?: number; readonly maxLagMs?: number } = {}
): Promise<AbReport> => {
  const pairs = Math.max(1, opts.pairs ?? 2)
  const maxLagMs = opts.maxLagMs ?? 40
  const schedule = buildAlternatingSchedule(pairs)
  const samples: AbSample[] = []
  const cpuCount = Math.max(1, os.cpus().length)

  for (let i = 0; i < schedule.length; i++) {
    const side = schedule[i]!
    const url = side === "A" ? urlA : urlB
    const lagBefore = await measureEventLoopLagMs()
    const res = await runner(url)
    const lagAfter = await measureEventLoopLagMs()
    const load1m = Number((os.loadavg()[0] ?? 0).toFixed(2))
    const lag = Math.max(lagBefore, lagAfter)
    const noisy = lag > maxLagMs || load1m > cpuCount * 1.5
    samples.push({
      round: i + 1,
      side,
      url,
      durationMs: res.durationMs,
      findingsCount: res.findingsCount,
      loadAvg1m: load1m,
      eventLoopLagMs: lag,
      noisy
    })
  }

  const cleanA = samples.filter((s) => s.side === "A" && !s.noisy)
  const cleanB = samples.filter((s) => s.side === "B" && !s.noisy)
  const useA = cleanA.length > 0 ? cleanA : samples.filter((s) => s.side === "A")
  const useB = cleanB.length > 0 ? cleanB : samples.filter((s) => s.side === "B")

  const durationMs = summarizeAbMetric(
    useA.map((s) => s.durationMs),
    useB.map((s) => s.durationMs),
    150
  )
  const findingsCount = summarizeAbMetric(
    useA.map((s) => s.findingsCount),
    useB.map((s) => s.findingsCount),
    0.5
  )

  const verdict =
    findingsCount.verdict !== "noise"
      ? findingsCount.verdict
      : durationMs.verdict

  return {
    urlA,
    urlB,
    pairs,
    schedule,
    noisyRounds: samples.filter((s) => s.noisy).length,
    samples,
    durationMs,
    findingsCount,
    verdict
  }
}
