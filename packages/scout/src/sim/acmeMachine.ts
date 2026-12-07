import type { Fx, Machine } from "./machine.ts"

export interface AcmeBugs {
  readonly doubleSubmit?: boolean
  readonly staleRace?: boolean
  readonly swallowed500?: boolean
  readonly timerCrash55m?: boolean
  readonly reloadStateLost?: boolean
  readonly logoutDesync?: boolean
  readonly idbBlocked?: boolean
}

export interface AcmeState {
  readonly authed: boolean
  readonly plan: "free" | "pro"
  readonly selectedTag: "all" | "pro" | "security"
  readonly catalogTag: "all" | "pro" | "security"
  readonly catalogLoading: boolean
  readonly activeReqSeq: number
  readonly submitting: boolean
  readonly inFlightOrders: number
  readonly lastHttpStatus: number | null
  readonly orderCount: number
  readonly errorBanner: string | null
  readonly reloadedExpectPlan: "free" | "pro" | null
}

export type AcmeEvent =
  | { readonly _tag: "SelectPlan"; readonly plan: "free" | "pro" }
  | { readonly _tag: "SelectTag"; readonly tag: "pro" | "security" }
  | { readonly _tag: "CatalogOk"; readonly tag: "pro" | "security"; readonly seq: number }
  | { readonly _tag: "CatalogErr"; readonly status: number }
  | { readonly _tag: "SubmitOrder" }
  | { readonly _tag: "OrderOk" }
  | { readonly _tag: "OrderErr" }
  | { readonly _tag: "Logout" }
  | { readonly _tag: "PeerLoggedOut" }
  | { readonly _tag: "RefreshTimer" }

export const createAcmeMachine = (bugs: AcmeBugs = {}): Machine<AcmeState, AcmeEvent> => ({
  name: "acme-cloud",
  init: ({ url, storage }) => {
    const parsed = new URL(url, "http://acme.local")
    const plan = parsed.searchParams.get("plan") === "pro" ? "pro" : "free"
    const expected = storage.expectedPlan === "pro" ? "pro" : null
    const authed = storage.loggedOut !== "1"
    const initState: AcmeState = {
      authed,
      plan,
      selectedTag: "all",
      catalogTag: "all",
      catalogLoading: false,
      activeReqSeq: 0,
      submitting: false,
      inFlightOrders: 0,
      lastHttpStatus: null,
      orderCount: 0,
      errorBanner: null,
      reloadedExpectPlan: expected
    }
    const fxs: Fx<AcmeEvent>[] = [
      { _tag: "IdbOpen", db: "acme_cache", version: 1, closesOnVersionChange: !bugs.idbBlocked },
      {
        _tag: "Timer",
        timerId: "token_refresh",
        delayMs: 55 * 60 * 1000,
        onFire: () => {
          if (bugs.timerCrash55m) {
            throw new TypeError("Cannot read properties of null (reading 'refreshToken')")
          }
          return { _tag: "RefreshTimer" }
        }
      }
    ]
    return [initState, fxs]
  },
  encodeUrl: (s) => (bugs.reloadStateLost ? "/" : s.plan === "pro" ? "/?plan=pro" : "/"),
  reloadCheck: (before, after) =>
    before.plan !== after.plan
      ? `reload_preserves_plan: F5 reload lost plan=${before.plan} (reverted to ${after.plan})`
      : null,
  actionsFor: (s) => {
    if (!s.authed) return []
    const out: AcmeEvent[] = [
      { _tag: "SelectPlan", plan: s.plan === "free" ? "pro" : "free" },
      { _tag: "SelectTag", tag: "pro" },
      { _tag: "SelectTag", tag: "security" },
      { _tag: "Logout" }
    ]
    if (bugs.doubleSubmit || !s.submitting) {
      out.push({ _tag: "SubmitOrder" })
    }
    return out
  },
  onBroadcast: (_s, channel, msg) => (channel === "auth" && msg === "logout" ? { _tag: "PeerLoggedOut" } : null),
  serverRespond: (endpoint, payload) => ({ endpoint, ...(payload ?? {}), ok: true }),
  step: (s, ev) => {
    if (ev._tag === "SelectPlan") {
      return [{ ...s, plan: ev.plan, reloadedExpectPlan: null }, []]
    }
    if (ev._tag === "SelectTag") {
      const seq = s.activeReqSeq + 1
      return [
        { ...s, selectedTag: ev.tag, catalogLoading: true, activeReqSeq: seq, errorBanner: null, lastHttpStatus: null },
        [
          {
            _tag: "Http",
            reqId: `cat_${seq}`,
            endpoint: "/api/catalog",
            payload: { tag: ev.tag },
            onOk: () => ({ _tag: "CatalogOk", tag: ev.tag, seq }),
            onError: (status) => ({ _tag: "CatalogErr", status })
          }
        ]
      ]
    }
    if (ev._tag === "CatalogOk") {
      if (!bugs.staleRace && ev.seq !== s.activeReqSeq) return [s, []]
      return [{ ...s, catalogTag: ev.tag, catalogLoading: false, errorBanner: null, lastHttpStatus: 200 }, []]
    }
    if (ev._tag === "CatalogErr") {
      if (bugs.swallowed500) return [{ ...s, catalogLoading: false, lastHttpStatus: ev.status }, []]
      return [{ ...s, catalogLoading: false, lastHttpStatus: ev.status, errorBanner: `HTTP ${ev.status}` }, []]
    }
    if (ev._tag === "SubmitOrder") {
      if (!bugs.doubleSubmit && s.submitting) return [s, []]
      return [
        { ...s, submitting: true, inFlightOrders: s.inFlightOrders + 1 },
        [
          {
            _tag: "Http",
            reqId: `ord_${s.activeReqSeq + 1}`,
            endpoint: "/api/checkout",
            onOk: () => ({ _tag: "OrderOk" }),
            onError: () => ({ _tag: "OrderErr" })
          }
        ]
      ]
    }
    if (ev._tag === "OrderOk") {
      const rem = Math.max(0, s.inFlightOrders - 1)
      return [{ ...s, submitting: rem > 0, inFlightOrders: rem, orderCount: s.orderCount + 1 }, []]
    }
    if (ev._tag === "OrderErr") {
      const rem = Math.max(0, s.inFlightOrders - 1)
      return [{ ...s, submitting: rem > 0, inFlightOrders: rem, errorBanner: "Checkout failed" }, []]
    }
    if (ev._tag === "Logout") {
      const fxs: Fx<AcmeEvent>[] = [{ _tag: "StorageWrite", key: "loggedOut", value: "1" }]
      if (!bugs.logoutDesync) fxs.push({ _tag: "Broadcast", channel: "auth", message: "logout" })
      return [{ ...s, authed: false }, fxs]
    }
    if (ev._tag === "PeerLoggedOut") {
      return [{ ...s, authed: false }, []]
    }
    return [s, []]
  },
  invariants: [
    {
      id: "no_double_charge",
      check: (tabs) =>
        tabs.some((t) => t.inFlightOrders > 1)
          ? "Concurrent double-submit fired >1 in-flight /api/checkout requests"
          : null
    },
    {
      id: "no_stale_catalog_race",
      check: (tabs) => {
        for (const t of tabs) {
          if (!t.catalogLoading && t.catalogTag !== "all" && t.selectedTag !== "all" && t.catalogTag !== t.selectedTag && !t.errorBanner) {
            return `Stale HTTP response overwrote catalogTag=${t.catalogTag} while selectedTag=${t.selectedTag}`
          }
        }
        return null
      }
    },
    {
      id: "no_swallowed_500",
      check: (tabs) =>
        tabs.some((t) => t.lastHttpStatus !== null && t.lastHttpStatus >= 500 && !t.errorBanner)
          ? "HTTP 500 response was swallowed with no visible error banner"
          : null
    },
    {
      id: "reload_preserves_plan",
      check: (tabs) => {
        for (const t of tabs) {
          if (t.reloadedExpectPlan === "pro" && t.plan !== "pro") {
            return `Reload lost plan=pro (reverted to ${t.plan})`
          }
        }
        return null
      }
    },
    {
      id: "cross_tab_auth_sync",
      check: (tabs) => {
        const anyOut = tabs.some((t) => !t.authed)
        const anyIn = tabs.some((t) => t.authed)
        return anyOut && anyIn ? "Tab A logged out while Tab B remained authenticated" : null
      }
    }
  ]
})
