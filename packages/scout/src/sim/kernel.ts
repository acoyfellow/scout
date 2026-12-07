import type { Fx, Machine, SimWorldView } from "./machine.ts"

export interface InFlightHttp<E> {
  readonly id: string
  readonly tabIdx: number
  readonly endpoint: string
  readonly payload?: Record<string, unknown> | undefined
  readonly onOk: (body: Record<string, unknown>) => E
  readonly onError: (status: number) => E
}

export interface ScheduledTimer<E> {
  readonly id: string
  readonly tabIdx: number
  readonly dueAt: number
  readonly onFire: () => E
}

export interface WitnessStep {
  readonly seq: number
  readonly kind: "action" | "http" | "clock" | "reload" | "idb_upgrade"
  readonly tabIdx: number
  readonly detail: string
}

export class SimWorld<S, E> {
  readonly machine: Machine<S, E>
  tabs: S[] = []
  nowMs = 1_767_225_600_000
  storage: Record<string, string> = {}
  pendingHttp: InFlightHttp<E>[] = []
  pendingTimers: ScheduledTimer<E>[] = []
  openIdbs: Map<string, { version: number; tabIdx: number; closesOnVersionChange: boolean }[]> = new Map()
  idbBlocked: string[] = []
  crashedErrors: string[] = []
  totalCharges = 0
  witness: WitnessStep[] = []
  private seq = 0

  constructor(machine: Machine<S, E>, tabCount: number) {
    this.machine = machine
    for (let i = 0; i < tabCount; i++) {
      const [s, fxs] = machine.init({ url: "/", storage: { ...this.storage }, nowMs: this.nowMs })
      this.tabs.push(s)
      this.applyEffects(i, fxs)
    }
  }

  view(): SimWorldView {
    return {
      nowMs: this.nowMs,
      storage: this.storage,
      idbBlocked: this.idbBlocked,
      crashedErrors: this.crashedErrors,
      totalCharges: this.totalCharges
    }
  }

  private applyEffects(tabIdx: number, fxs: readonly Fx<E>[]) {
    for (const fx of fxs) {
      if (fx._tag === "Http") {
        this.pendingHttp.push({
          id: fx.reqId,
          tabIdx,
          endpoint: fx.endpoint,
          payload: fx.payload,
          onOk: fx.onOk,
          onError: fx.onError
        })
      } else if (fx._tag === "Timer") {
        this.pendingTimers.push({
          id: fx.timerId,
          tabIdx,
          dueAt: this.nowMs + fx.delayMs,
          onFire: fx.onFire
        })
      } else if (fx._tag === "StorageWrite") {
        if (fx.value === null) delete this.storage[fx.key]
        else this.storage[fx.key] = fx.value
      } else if (fx._tag === "Broadcast") {
        if (this.machine.onBroadcast) {
          for (let other = 0; other < this.tabs.length; other++) {
            if (other === tabIdx) continue
            const ev = this.machine.onBroadcast(this.tabs[other]!, fx.channel, fx.message)
            if (ev) this.dispatchEvent(other, ev)
          }
        }
      } else if (fx._tag === "IdbOpen") {
        const list = this.openIdbs.get(fx.db) ?? []
        const blockers = list.filter((h) => h.tabIdx !== tabIdx && h.version < fx.version && !h.closesOnVersionChange)
        if (blockers.length > 0) {
          this.idbBlocked.push(`${fx.db}@v${fx.version}`)
        } else {
          const kept = list.filter((h) => h.tabIdx === tabIdx || h.version >= fx.version)
          kept.push({ version: fx.version, tabIdx, closesOnVersionChange: fx.closesOnVersionChange })
          this.openIdbs.set(fx.db, kept)
        }
      }
    }
  }

  private dispatchEvent(tabIdx: number, event: E) {
    try {
      const [next, fxs] = this.machine.step(this.tabs[tabIdx]!, event, this.nowMs)
      this.tabs[tabIdx] = next
      this.applyEffects(tabIdx, fxs)
    } catch (err) {
      this.crashedErrors.push(err instanceof Error ? err.message : String(err))
    }
  }

  stepUserAction(tabIdx: number, event: E) {
    this.witness.push({ seq: ++this.seq, kind: "action", tabIdx, detail: JSON.stringify(event) })
    this.dispatchEvent(tabIdx, event)
  }

  deliverHttp(idx: number, mode: "ok" | "500") {
    const [req] = this.pendingHttp.splice(idx, 1)
    if (!req) return
    this.witness.push({
      seq: ++this.seq,
      kind: "http",
      tabIdx: req.tabIdx,
      detail: `${mode.toUpperCase()} ${req.endpoint} (${req.id})`
    })
    if (mode === "ok") {
      const body = this.machine.serverRespond(req.endpoint, req.payload)
      if (req.endpoint === "/api/checkout") this.totalCharges++
      this.dispatchEvent(req.tabIdx, req.onOk(body))
    } else {
      this.dispatchEvent(req.tabIdx, req.onError(500))
    }
  }

  advanceClock(deltaMs: number) {
    const target = this.nowMs + Math.max(1, deltaMs)
    this.witness.push({ seq: ++this.seq, kind: "clock", tabIdx: -1, detail: `+${Math.round(deltaMs / 1000)}s` })
    let guard = 0
    while (guard++ < 32) {
      let bestIdx = -1
      for (let i = 0; i < this.pendingTimers.length; i++) {
        if (
          this.pendingTimers[i]!.dueAt <= target &&
          (bestIdx === -1 || this.pendingTimers[i]!.dueAt < this.pendingTimers[bestIdx]!.dueAt)
        ) {
          bestIdx = i
        }
      }
      if (bestIdx === -1) break
      const [timer] = this.pendingTimers.splice(bestIdx, 1)
      if (!timer) break
      this.nowMs = timer.dueAt
      try {
        const ev = timer.onFire()
        this.dispatchEvent(timer.tabIdx, ev)
      } catch (err) {
        this.crashedErrors.push(err instanceof Error ? err.message : String(err))
      }
    }
    this.nowMs = target
  }

  reloadTab(tabIdx: number) {
    const before = this.tabs[tabIdx]!
    const url = this.machine.encodeUrl(before)
    this.witness.push({ seq: ++this.seq, kind: "reload", tabIdx, detail: `F5 ${url}` })
    this.pendingHttp = this.pendingHttp.filter((r) => r.tabIdx !== tabIdx)
    this.pendingTimers = this.pendingTimers.filter((t) => t.tabIdx !== tabIdx)
    const [next, fxs] = this.machine.init({ url, storage: { ...this.storage }, nowMs: this.nowMs })
    this.tabs[tabIdx] = next
    this.applyEffects(tabIdx, fxs)
    if (this.machine.reloadCheck) {
      const err = this.machine.reloadCheck(before, next)
      if (err) this.crashedErrors.push(err)
    }
  }

  upgradeIdb(tabIdx: number, db: string) {
    const list = this.openIdbs.get(db) ?? []
    const curMax = list.reduce((m, h) => Math.max(m, h.version), 0)
    if (curMax === 0) return
    this.witness.push({ seq: ++this.seq, kind: "idb_upgrade", tabIdx, detail: `${db} v${curMax} -> v${curMax + 1}` })
    this.applyEffects(tabIdx, [{ _tag: "IdbOpen", db, version: curMax + 1, closesOnVersionChange: true }])
  }

  checkInvariants(): string | null {
    if (this.crashedErrors.length > 0) return `uncaught_error: ${this.crashedErrors[0]}`
    if (this.idbBlocked.length > 0) return `idb_version_blocked: ${this.idbBlocked[0]}`
    const v = this.view()
    for (const inv of this.machine.invariants) {
      const msg = inv.check(this.tabs, v)
      if (msg) return `${inv.id}: ${msg}`
    }
    return null
  }
}
