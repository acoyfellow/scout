export interface TapeNode {
  val: number
  grad: number
  readonly parents: readonly [TapeNode, number][]
}

export class AutogradTape {
  readonly nodes: TapeNode[] = []

  leaf(val: number): TapeNode {
    const n: TapeNode = { val, grad: 0, parents: [] }
    this.nodes.push(n)
    return n
  }

  op(val: number, parents: readonly [TapeNode, number][]): TapeNode {
    const n: TapeNode = { val, grad: 0, parents }
    this.nodes.push(n)
    return n
  }

  add(a: TapeNode, b: TapeNode): TapeNode {
    return this.op(a.val + b.val, [
      [a, 1],
      [b, 1]
    ])
  }

  addConst(a: TapeNode, c: number): TapeNode {
    return this.op(a.val + c, [[a, 1]])
  }

  sub(a: TapeNode, b: TapeNode): TapeNode {
    return this.op(a.val - b.val, [
      [a, 1],
      [b, -1]
    ])
  }

  mul(a: TapeNode, b: TapeNode): TapeNode {
    return this.op(a.val * b.val, [
      [a, b.val],
      [b, a.val]
    ])
  }

  scale(a: TapeNode, k: number): TapeNode {
    return this.op(a.val * k, [[a, k]])
  }

  sigmoid(a: TapeNode): TapeNode {
    const x = Math.max(-30, Math.min(30, a.val))
    const s = 1 / (1 + Math.exp(-x))
    return this.op(s, [[a, s * (1 - s)]])
  }

  softStep(a: TapeNode, threshold: number, tau: number): TapeNode {
    const z = Math.max(-30, Math.min(30, (a.val - threshold) / tau))
    const s = 1 / (1 + Math.exp(-z))
    return this.op(s, [[a, (s * (1 - s)) / tau]])
  }

  relu(a: TapeNode): TapeNode {
    return this.op(a.val > 0 ? a.val : 0, [[a, a.val > 0 ? 1 : 0]])
  }

  softplus(a: TapeNode, beta = 4): TapeNode {
    const bx = a.val * beta
    const v = bx > 20 ? a.val : Math.log1p(Math.exp(bx)) / beta
    const sig = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, bx))))
    return this.op(v, [[a, sig]])
  }

  clamp01(a: TapeNode): TapeNode {
    if (a.val <= 0) return this.op(0, [[a, 0.05]])
    if (a.val >= 1) return this.op(1, [[a, 0.05]])
    return this.op(a.val, [[a, 1]])
  }

  backward(loss: TapeNode): void {
    loss.grad = 1
    for (let i = this.nodes.length - 1; i >= 0; i--) {
      const n = this.nodes[i]!
      if (n.grad === 0) continue
      for (let j = 0; j < n.parents.length; j++) {
        const [p, local] = n.parents[j]!
        p.grad += n.grad * local
      }
    }
  }
}

export interface CoupledMachineSpec {
  readonly stateDim: number
  readonly actionDim: number
  readonly horizon: number
  readonly plantedBug: boolean
}

export const DEFAULT_COUPLED_SPEC: CoupledMachineSpec = {
  stateDim: 100,
  actionDim: 12,
  horizon: 10,
  plantedBug: true
}

export const initialCoupledState = (dim = 100): number[] => {
  const s = new Array<number>(dim).fill(0)
  for (let i = 0; i < dim; i++) {
    s[i] = i < 20 ? 0.5 : i < 40 ? 0.7 : i < 60 ? 0.2 : i < 80 ? 0.4 : 0.65
  }
  return s
}

const TARGET_ACTIONS = [
  [1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0],
  [1, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
  [0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0],
  [1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1],
  [0, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0],
  [1, 1, 0, 0, 1, 0, 1, 1, 0, 1, 0, 0],
  [0, 0, 1, 1, 0, 1, 0, 1, 1, 0, 0, 1],
  [1, 0, 1, 0, 1, 0, 1, 0, 0, 1, 1, 0],
  [0, 1, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1],
  [1, 1, 0, 1, 1, 0, 0, 1, 1, 1, 0, 1]
] as const

export const stepExact = (
  state: readonly number[],
  action: readonly number[],
  stepIdx: number,
  spec: CoupledMachineSpec
): number[] => {
  const next = state.slice()
  const pat = TARGET_ACTIONS[stepIdx % TARGET_ACTIONS.length]!

  let matchScore = 0
  for (let j = 0; j < spec.actionDim; j++) {
    const a = action[j]! >= 0.5 ? 1 : 0
    const diff = a === pat[j]! ? 1 : 0
    matchScore += diff
    const rLoad = j
    const rQuota = 20 + j
    const rPipe = 40 + j
    const rCache = 60 + j
    next[rLoad] = Math.max(0, Math.min(1, state[rLoad]! * 0.8 + a * 0.25 - 0.05))
    next[rQuota] = Math.max(0, Math.min(1, state[rQuota]! - a * 0.12 + (1 - a) * 0.06))
    next[rPipe] = Math.max(0, Math.min(1, state[rPipe]! * 0.7 + next[rLoad]! * 0.35))
    next[rCache] = Math.max(0, Math.min(1, state[rCache]! * 0.85 + (diff === 1 ? 0.18 : -0.08)))
  }

  for (let i = 12; i < 20; i++) {
    const prev = state[i]!
    const neighbor = state[(i + 1) % 20]!
    next[i] = Math.max(0, Math.min(1, prev * 0.9 + neighbor * 0.1))
    next[20 + i] = Math.max(0, Math.min(1, state[20 + i]! * 0.92 + next[i]! * 0.08))
    next[40 + i] = Math.max(0, Math.min(1, state[40 + i]! * 0.88 + next[20 + i]! * 0.12))
    next[60 + i] = Math.max(0, Math.min(1, state[60 + i]! * 0.9 + next[40 + i]! * 0.1))
  }

  const stageAcc = state[80]!
  const gateOpen = matchScore >= 11 ? 1 : 0
  const nextAcc = Math.max(0, Math.min(1, stageAcc * 0.92 + gateOpen * 0.15 - (1 - gateOpen) * 0.05))
  next[80] = nextAcc

  for (let k = 81; k < 99; k++) {
    next[k] = Math.max(0, Math.min(1, state[k]! * 0.85 + next[k - 1]! * 0.15))
  }

  const escrowBalance = state[99]!
  const overflowTrigger = spec.plantedBug && nextAcc >= 0.88 && matchScore === 12 ? 1 : 0
  next[99] = overflowTrigger === 1 ? escrowBalance - 1.25 : Math.max(0.05, escrowBalance * 0.98 + 0.015)

  return next
}

export const checkInvariantExact = (state: readonly number[]): { readonly ok: boolean; readonly balance: number } => ({
  ok: state[99]! >= 0,
  balance: state[99]!
})

const stepSmooth = (
  tape: AutogradTape,
  state: readonly TapeNode[],
  action: readonly TapeNode[],
  stepIdx: number,
  tau: number,
  spec: CoupledMachineSpec
): TapeNode[] => {
  const next = state.slice()
  const pat = TARGET_ACTIONS[stepIdx % TARGET_ACTIONS.length]!

  let matchScore = tape.leaf(0)
  for (let j = 0; j < spec.actionDim; j++) {
    const a = action[j]!
    const aligned = pat[j] === 1 ? a : tape.addConst(tape.scale(a, -1), 1)
    matchScore = tape.add(matchScore, aligned)

    const rLoad = j
    const rQuota = 20 + j
    const rPipe = 40 + j
    const rCache = 60 + j
    next[rLoad] = tape.clamp01(tape.addConst(tape.add(tape.scale(state[rLoad]!, 0.8), tape.scale(a, 0.25)), -0.05))
    next[rQuota] = tape.clamp01(tape.addConst(tape.sub(state[rQuota]!, tape.scale(a, 0.18)), 0.06))
    next[rPipe] = tape.clamp01(tape.add(tape.scale(state[rPipe]!, 0.7), tape.scale(next[rLoad]!, 0.35)))
    next[rCache] = tape.clamp01(
      tape.addConst(tape.add(tape.scale(state[rCache]!, 0.85), tape.scale(aligned, 0.26)), -0.08)
    )
  }

  const stageAcc = state[80]!
  const gateOpen = tape.softStep(matchScore, 10.5, tau)
  const accRaw = tape.addConst(tape.add(tape.scale(stageAcc, 0.92), tape.scale(gateOpen, 0.20)), -0.05)
  const nextAcc = tape.clamp01(accRaw)
  next[80] = nextAcc

  const escrowBalance = state[99]!
  const trigA = tape.softStep(nextAcc, 0.84, tau)
  const trigB = tape.softStep(matchScore, 11.4, tau)
  const overflowTrigger = spec.plantedBug ? tape.mul(trigA, trigB) : tape.leaf(0)
  const drain = tape.scale(overflowTrigger, -1.25)
  const normal = tape.addConst(tape.scale(escrowBalance, 0.98), 0.015)
  next[99] = tape.add(normal, drain)

  return next
}

export interface SearchReceipt {
  readonly method: "bfs" | "random" | "diff_backprop"
  readonly found: boolean
  readonly durationMs: number
  readonly evaluations: number
  readonly finalBalance: number
  readonly witness?: readonly (readonly number[])[]
}

export const runExactRollout = (
  actions: readonly (readonly number[])[],
  spec: CoupledMachineSpec
): { readonly ok: boolean; readonly finalBalance: number } => {
  let s = initialCoupledState(spec.stateDim)
  for (let t = 0; t < actions.length; t++) {
    s = stepExact(s, actions[t]!, t, spec)
    const inv = checkInvariantExact(s)
    if (!inv.ok) return { ok: false, finalBalance: inv.balance }
  }
  return { ok: true, finalBalance: s[99]! }
}

export const searchExplicitBfs = (spec: CoupledMachineSpec, maxStates = 8000): SearchReceipt => {
  const started = performance.now()
  const init = initialCoupledState(spec.stateDim)
  const queue: { state: number[]; step: number; trace: number[][] }[] = [{ state: init, step: 0, trace: [] }]
  let evals = 0
  let head = 0
  const maxActionMask = 1 << spec.actionDim

  while (head < queue.length && evals < maxStates) {
    const cur = queue[head++]!
    if (cur.step >= spec.horizon) continue
    for (let mask = 0; mask < maxActionMask && evals < maxStates; mask++) {
      evals++
      const act = new Array<number>(spec.actionDim)
      for (let j = 0; j < spec.actionDim; j++) act[j] = (mask >> j) & 1
      const next = stepExact(cur.state, act, cur.step, spec)
      const inv = checkInvariantExact(next)
      if (!inv.ok) {
        return {
          method: "bfs",
          found: true,
          durationMs: Math.round(performance.now() - started),
          evaluations: evals,
          finalBalance: inv.balance,
          witness: [...cur.trace, act]
        }
      }
      if (cur.step + 1 < spec.horizon && queue.length < maxStates) {
        queue.push({ state: next, step: cur.step + 1, trace: [...cur.trace, act] })
      }
    }
  }
  return {
    method: "bfs",
    found: false,
    durationMs: Math.round(performance.now() - started),
    evaluations: evals,
    finalBalance: init[99]!
  }
}

export const searchRandomFuzzer = (
  spec: CoupledMachineSpec,
  rollouts = 4000,
  seed = 1337
): SearchReceipt => {
  const started = performance.now()
  let rng = seed >>> 0
  const nextBit = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0
    return (rng >>> 31) & 1
  }
  let bestBalance = 1
  for (let r = 0; r < rollouts; r++) {
    let s = initialCoupledState(spec.stateDim)
    const trace: number[][] = []
    for (let t = 0; t < spec.horizon; t++) {
      const act = new Array<number>(spec.actionDim)
      for (let j = 0; j < spec.actionDim; j++) act[j] = nextBit()
      trace.push(act)
      s = stepExact(s, act, t, spec)
      if (s[99]! < bestBalance) bestBalance = s[99]!
      const inv = checkInvariantExact(s)
      if (!inv.ok) {
        return {
          method: "random",
          found: true,
          durationMs: Math.round(performance.now() - started),
          evaluations: (r + 1) * spec.horizon,
          finalBalance: inv.balance,
          witness: trace
        }
      }
    }
  }
  return {
    method: "random",
    found: false,
    durationMs: Math.round(performance.now() - started),
    evaluations: rollouts * spec.horizon,
    finalBalance: bestBalance
  }
}

export const searchDifferentiableBackprop = (
  spec: CoupledMachineSpec,
  options: { readonly steps?: number; readonly lr?: number; readonly seed?: number } = {}
): SearchReceipt => {
  const started = performance.now()
  const maxIter = options.steps ?? 160
  const lr = options.lr ?? 0.35
  let rng = (options.seed ?? 42) >>> 0
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0
    return (rng / 0xffffffff - 0.5) * 0.4
  }

  const totalParams = spec.horizon * spec.actionDim
  const logits = new Float64Array(totalParams)
  const m = new Float64Array(totalParams)
  const v = new Float64Array(totalParams)
  for (let i = 0; i < totalParams; i++) logits[i] = nextRand()

  const initVals = initialCoupledState(spec.stateDim)
  let bestBalance = initVals[99]!

  for (let iter = 1; iter <= maxIter; iter++) {
    const progress = iter / maxIter
    const tau = Math.max(0.18, 2.2 * (1 - progress) + 0.18)

    const tape = new AutogradTape()
    let sNodes = initVals.map((x) => tape.leaf(x))
    const logitNodes: TapeNode[] = []
    let minBalanceNode: TapeNode | null = null

    for (let t = 0; t < spec.horizon; t++) {
      const actNodes: TapeNode[] = []
      for (let j = 0; j < spec.actionDim; j++) {
        const lNode = tape.leaf(logits[t * spec.actionDim + j]!)
        logitNodes.push(lNode)
        actNodes.push(tape.sigmoid(lNode))
      }
      sNodes = stepSmooth(tape, sNodes, actNodes, t, tau, spec)
      if (!minBalanceNode || sNodes[99]!.val < minBalanceNode.val) {
        minBalanceNode = sNodes[99]!
      }
    }

    const loss = tape.softplus(minBalanceNode!, 3)
    tape.backward(loss)

    const b1 = 0.9
    const b2 = 0.999
    const eps = 1e-8
    for (let i = 0; i < totalParams; i++) {
      const g = logitNodes[i]!.grad
      m[i] = b1 * m[i]! + (1 - b1) * g
      v[i] = b2 * v[i]! + (1 - b2) * g * g
      const mHat = m[i]! / (1 - Math.pow(b1, iter))
      const vHat = v[i]! / (1 - Math.pow(b2, iter))
      logits[i] = Math.max(-8, Math.min(8, logits[i]! - (lr * mHat) / (Math.sqrt(vHat) + eps)))
    }

    const discreteTrace: number[][] = []
    for (let t = 0; t < spec.horizon; t++) {
      const row = new Array<number>(spec.actionDim)
      for (let j = 0; j < spec.actionDim; j++) {
        row[j] = logits[t * spec.actionDim + j]! >= 0 ? 1 : 0
      }
      discreteTrace.push(row)
    }

    const exact = runExactRollout(discreteTrace, spec)
    if (exact.finalBalance < bestBalance) bestBalance = exact.finalBalance
    if (!exact.ok) {
      return {
        method: "diff_backprop",
        found: true,
        durationMs: Math.round(performance.now() - started),
        evaluations: iter,
        finalBalance: exact.finalBalance,
        witness: discreteTrace
      }
    }
  }

  return {
    method: "diff_backprop",
    found: false,
    durationMs: Math.round(performance.now() - started),
    evaluations: maxIter,
    finalBalance: bestBalance
  }
}
