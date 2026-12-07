import { createHash } from "node:crypto"
import type {
  ActorHandle,
  ActorPool,
  CanonicalDigestKind,
  ClockController,
  DigestResult,
  StorageSnapshot,
  TargetInfo,
  TargetTracker,
  TraceBus,
  TraceEvent
} from "./types.ts"

export const VIRTUAL_CLOCK_INIT_SCRIPT = `(() => {
  if (window.__SCOUT_CLOCK__) return;
  const RealDate = window.Date;
  const realSetTimeout = window.setTimeout.bind(window);
  const realClearTimeout = window.clearTimeout.bind(window);
  const realSetInterval = window.setInterval.bind(window);
  const realClearInterval = window.clearInterval.bind(window);
  let installed = false;
  let nowMs = RealDate.now();
  let nextTimerId = 1;
  const timers = new Map();

  const makeRng = (seedStr) => {
    let h = 2166136261;
    for (let i = 0; i < seedStr.length; i++) {
      h ^= seedStr.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    let a = h >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  class VirtualDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(installed ? nowMs : RealDate.now());
      else super(...args);
    }
    static now() {
      return installed ? nowMs : RealDate.now();
    }
  }

  window.__SCOUT_CLOCK__ = {
    install(epochMs, seedStr) {
      installed = true;
      nowMs = typeof epochMs === "number" ? epochMs : RealDate.now();
      window.Date = VirtualDate;
      if (seedStr) {
        const rng = makeRng(String(seedStr));
        Math.random = rng;
      }
      window.setTimeout = (fn, delay, ...args) => {
        const d = Math.max(0, Number(delay) || 0);
        if (d < 5000) return realSetTimeout(fn, d, ...args);
        const id = nextTimerId++;
        timers.set(id, { id, fn, args, dueAt: nowMs + d, interval: null });
        return id;
      };
      window.clearTimeout = (id) => {
        timers.delete(id);
        realClearTimeout(id);
      };
      window.setInterval = (fn, delay, ...args) => {
        const d = Math.max(10, Number(delay) || 10);
        if (d < 5000) return realSetInterval(fn, d, ...args);
        const id = nextTimerId++;
        timers.set(id, { id, fn, args, dueAt: nowMs + d, interval: d });
        return id;
      };
      window.clearInterval = (id) => {
        timers.delete(id);
        realClearInterval(id);
      };
      return { installed: true, nowMs };
    },
    advance(deltaMs) {
      const target = nowMs + Math.max(0, Number(deltaMs) || 0);
      let fired = 0;
      let guard = 0;
      const errors = [];
      while (guard++ < 64) {
        let next = null;
        for (const t of timers.values()) {
          if (t.dueAt <= target && (!next || t.dueAt < next.dueAt)) next = t;
        }
        if (!next) break;
        nowMs = next.dueAt;
        if (next.interval) {
          next.dueAt = nowMs + next.interval;
        } else {
          timers.delete(next.id);
        }
        fired++;
        if (typeof next.fn === "function") {
          try {
            next.fn(...next.args);
          } catch (err) {
            errors.push(err && err.message ? err.name + ": " + err.message : String(err));
          }
        }
      }
      nowMs = target;
      return { nowMs, fired, pending: timers.size, errors };
    },
    now() {
      return installed ? nowMs : RealDate.now();
    }
  };
})();`

export const createSeededRng = (seed: string, label: string): (() => number) => {
  const hex = createHash("sha256").update(`${seed}:${label}`).digest("hex").slice(0, 8)
  let a = parseInt(hex, 16) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const createTraceBus = (): TraceBus => {
  const events: TraceEvent[] = []
  const started = Date.now()
  return {
    emit(type: string, payload: Record<string, unknown> = {}) {
      events.push({ seq: events.length + 1, tsMs: Date.now() - started, type, payload })
    },
    read(type?: string) {
      return type ? events.filter((e) => e.type === type) : events.slice()
    }
  }
}

export const createClockController = (page: any, seed: string, trace: TraceBus): ClockController => ({
  async install(epochMs = 1767225600000) {
    trace.emit("clock:install", { epochMs, seed })
    await page
      .evaluate(
        ({ ep, sd }: { ep: number; sd: string }) => {
          const c = (window as any).__SCOUT_CLOCK__
          if (c) c.install(ep, sd)
        },
        { ep: epochMs, sd: seed }
      )
      .catch(() => {})
  },
  async advance(deltaMs: number) {
    const res = (await page
      .evaluate((d: number) => {
        const c = (window as any).__SCOUT_CLOCK__
        return c ? c.advance(d) : { nowMs: Date.now(), fired: 0, pending: 0, errors: [] }
      }, deltaMs)
      .catch(() => ({ nowMs: Date.now(), fired: 0, pending: 0, errors: [] }))) as {
      nowMs: number
      fired: number
      pending: number
      errors: string[]
    }
    trace.emit("clock:advance", { deltaMs, fired: res.fired, pending: res.pending, errors: res.errors.length })
    return res
  },
  async now() {
    return (await page
      .evaluate(() => {
        const c = (window as any).__SCOUT_CLOCK__
        return c ? c.now() : Date.now()
      })
      .catch(() => Date.now())) as number
  }
})

export const createActorPool = (page: any, trace: TraceBus): { pool: ActorPool; cleanup: () => Promise<void> } => {
  const spawnedPages: any[] = []
  const spawnedContexts: any[] = []
  let seq = 0

  const pool: ActorPool = {
    async spawn(opts = {}) {
      const sameContext = opts.sameContext !== false
      const ctx = page.context()
      const browser = ctx?.browser?.()
      let newPage: any
      if (sameContext || !browser) {
        newPage = await ctx.newPage()
      } else {
        const freshCtx = await browser.newContext()
        spawnedContexts.push(freshCtx)
        newPage = await freshCtx.newPage()
      }
      spawnedPages.push(newPage)
      const cdp = await newPage
        .context()
        .newCDPSession(newPage)
        .catch(() => null)
      const id = `actor_${++seq}`
      trace.emit("actor:spawn", { id, sameContext })
      const handle: ActorHandle = {
        id,
        page: newPage,
        cdp,
        async close() {
          await newPage.close().catch(() => {})
        }
      }
      return handle
    }
  }

  const cleanup = async () => {
    for (const p of spawnedPages) await p.close().catch(() => {})
    for (const c of spawnedContexts) await c.close().catch(() => {})
  }

  return { pool, cleanup }
}

export const createTargetTracker = (page: any, trace: TraceBus): TargetTracker => {
  const targets: TargetInfo[] = []
  const listeners: Array<(t: TargetInfo) => void> = []
  const push = (t: TargetInfo) => {
    targets.push(t)
    trace.emit("target:attached", { type: t.type, url: t.url })
    for (const cb of listeners) cb(t)
  }

  try {
    page.on?.("worker", (w: any) => push({ type: "worker", url: String(w?.url?.() ?? "") }))
    page.on?.("frameattached", (f: any) => push({ type: "iframe", url: String(f?.url?.() ?? "") }))
    page.context?.()?.on?.("serviceworker", (sw: any) =>
      push({ type: "serviceworker", url: String(sw?.url?.() ?? "") })
    )
  } catch {}

  return {
    list() {
      return targets.slice()
    },
    onAttached(cb) {
      listeners.push(cb)
    }
  }
}

export const computeCanonicalDigest = async (page: any, kind: CanonicalDigestKind): Promise<DigestResult> => {
  const raw = (await page
    .evaluate((k: string) => {
      if (k === "storage") {
        const ls: [string, string][] = []
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i)
            if (key) ls.push([key, localStorage.getItem(key) ?? ""])
          }
        } catch {}
        ls.sort((a, b) => a[0].localeCompare(b[0]))
        return JSON.stringify(ls)
      }
      if (k === "styles") {
        const bs = getComputedStyle(document.body)
        const hs = getComputedStyle(document.documentElement)
        const inertCount = document.querySelectorAll("[inert]").length
        return JSON.stringify({
          bodyOverflow: bs.overflow,
          bodyOverflowY: bs.overflowY,
          bodyPointerEvents: bs.pointerEvents,
          htmlOverflow: hs.overflow,
          inertCount
        })
      }
      if (k === "dom") {
        const els = Array.from(document.querySelectorAll("main, h1, h2, button, a[href], [role='dialog'], [aria-selected='true']"))
          .slice(0, 80)
          .map((e) => `${e.tagName}:${e.getAttribute("aria-selected") ?? ""}:${(e.textContent ?? "").trim().slice(0, 32)}`)
        return JSON.stringify(els)
      }
      const nodes = Array.from(
        document.querySelectorAll("h1,h2,h3,button,a[href],input,select,textarea,[role='tab'],[role='dialog'],[aria-selected],[aria-expanded]")
      )
        .slice(0, 100)
        .map((el) => {
          const role = el.getAttribute("role") || el.tagName.toLowerCase()
          const label = (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 40)
          const sel = el.getAttribute("aria-selected") ?? ""
          const exp = el.getAttribute("aria-expanded") ?? ""
          const val = (el as HTMLInputElement).value ?? ""
          return `${role}|${label}|s=${sel}|e=${exp}|v=${val.slice(0, 24)}`
        })
      return JSON.stringify(nodes)
    }, kind)
    .catch(() => "[]")) as string

  const hash = createHash("sha256").update(raw).digest("hex").slice(0, 16)
  return { kind, hash, raw }
}

export const snapshotStorage = async (page: any): Promise<StorageSnapshot> =>
  (await page
    .evaluate(() => {
      const local: Record<string, string> = {}
      const session: Record<string, string> = {}
      try {
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i)
          if (k) local[k] = localStorage.getItem(k) ?? ""
        }
      } catch {}
      try {
        for (let i = 0; i < sessionStorage.length; i++) {
          const k = sessionStorage.key(i)
          if (k) session[k] = sessionStorage.getItem(k) ?? ""
        }
      } catch {}
      return { url: location.href, localStorage: local, sessionStorage: session }
    })
    .catch(() => ({ url: "", localStorage: {}, sessionStorage: {} }))) as StorageSnapshot

export const restoreStorage = async (page: any, snap: StorageSnapshot): Promise<void> => {
  await page
    .evaluate((s: StorageSnapshot) => {
      try {
        localStorage.clear()
        for (const [k, v] of Object.entries(s.localStorage)) localStorage.setItem(k, v)
      } catch {}
      try {
        sessionStorage.clear()
        for (const [k, v] of Object.entries(s.sessionStorage)) sessionStorage.setItem(k, v)
      } catch {}
    }, snap)
    .catch(() => {})
}

export const quiescePage = async (page: any, settleMs = 150): Promise<void> => {
  await page.waitForTimeout(settleMs).catch(() => {})
  await page
    .evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    .catch(() => {})
}
