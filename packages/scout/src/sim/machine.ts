export type Fx<E> =
  | {
      readonly _tag: "Http"
      readonly reqId: string
      readonly endpoint: string
      readonly payload?: Record<string, unknown>
      readonly onOk: (body: Record<string, unknown>) => E
      readonly onError: (status: number) => E
    }
  | {
      readonly _tag: "Timer"
      readonly timerId: string
      readonly delayMs: number
      readonly onFire: () => E
    }
  | {
      readonly _tag: "StorageWrite"
      readonly key: string
      readonly value: string | null
    }
  | {
      readonly _tag: "Broadcast"
      readonly channel: string
      readonly message: unknown
    }
  | {
      readonly _tag: "IdbOpen"
      readonly db: string
      readonly version: number
      readonly closesOnVersionChange: boolean
    }

export interface TabContext {
  readonly url: string
  readonly storage: Readonly<Record<string, string>>
  readonly nowMs: number
}

export interface SimInvariant<S> {
  readonly id: string
  readonly check: (tabs: readonly S[], world: SimWorldView) => string | null
}

export interface SimWorldView {
  readonly nowMs: number
  readonly storage: Readonly<Record<string, string>>
  readonly idbBlocked: readonly string[]
  readonly crashedErrors: readonly string[]
  readonly totalCharges: number
}

export interface Machine<S, E> {
  readonly name: string
  readonly init: (ctx: TabContext) => readonly [S, readonly Fx<E>[]]
  readonly step: (state: S, event: E, nowMs: number) => readonly [S, readonly Fx<E>[]]
  readonly actionsFor: (state: S) => readonly E[]
  readonly encodeUrl: (state: S) => string
  readonly reloadCheck?: (before: S, after: S) => string | null
  readonly onBroadcast?: (state: S, channel: string, message: unknown) => E | null
  readonly serverRespond: (endpoint: string, payload: Record<string, unknown> | undefined) => Record<string, unknown>
  readonly invariants: readonly SimInvariant<S>[]
}
