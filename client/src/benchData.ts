export type BenchmarkArm = {
  readonly label: string
  readonly durationMs: number
  readonly steps: number
  readonly bugsFound: number
  readonly totalBugs: number
  readonly caught: readonly string[]
  readonly missed: readonly string[]
}

export type BenchmarkReport = {
  readonly measuredAt: string
  readonly browser: string
  readonly domAgent: BenchmarkArm
  readonly scoutAgent: BenchmarkArm
}

export const MEASURED_BENCHMARK: BenchmarkReport = {
  "measuredAt": "2026-11-29T13:40:25.162Z",
  "browser": "Chromium (Playwright)",
  "domAgent": {
    "label": "Playwright DOM / visual check",
    "durationMs": 1517,
    "steps": 6,
    "bugsFound": 0,
    "totalBugs": 3,
    "caught": [],
    "missed": [
      "checkout_total_matches_payload",
      "zero_failed_fetches",
      "no_horizontal_overflow"
    ]
  },
  "scoutAgent": {
    "label": "Scout WebMCP diagnostics",
    "durationMs": 247,
    "steps": 5,
    "bugsFound": 3,
    "totalBugs": 3,
    "caught": [
      "checkout_total_matches_payload",
      "zero_failed_fetches",
      "no_horizontal_overflow"
    ],
    "missed": []
  }
}
