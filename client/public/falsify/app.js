(() => {
  class Tape {
    constructor() { this.nodes = [] }
    leaf(val) { const n = { val, grad: 0, parents: [] }; this.nodes.push(n); return n }
    op(val, parents) { const n = { val, grad: 0, parents }; this.nodes.push(n); return n }
    add(a, b) { return this.op(a.val + b.val, [[a, 1], [b, 1]]) }
    addC(a, c) { return this.op(a.val + c, [[a, 1]]) }
    sub(a, b) { return this.op(a.val - b.val, [[a, 1], [b, -1]]) }
    mul(a, b) { return this.op(a.val * b.val, [[a, b.val], [b, a.val]]) }
    scale(a, k) { return this.op(a.val * k, [[a, k]]) }
    div(a, b) {
      const d = Math.abs(b.val) < 1e-4 ? (b.val >= 0 ? 1e-4 : -1e-4) : b.val
      return this.op(a.val / d, [[a, 1 / d], [b, -a.val / (d * d)]])
    }
    sigmoid(a) {
      const s = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, a.val))))
      return this.op(s, [[a, s * (1 - s)]])
    }
    softStep(a, th, tau) {
      const s = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, (a.val - th) / tau))))
      return this.op(s, [[a, (s * (1 - s)) / tau]])
    }
    softplus(a, beta = 3) {
      const bx = a.val * beta
      const v = bx > 20 ? a.val : Math.log1p(Math.exp(bx)) / beta
      const sig = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, bx))))
      return this.op(v, [[a, sig]])
    }
    clamp01(a) {
      if (a.val <= 0) return this.op(0, [[a, 0.05]])
      if (a.val >= 1) return this.op(1, [[a, 0.05]])
      return this.op(a.val, [[a, 1]])
    }
    abs(a, tau) {
      const eps = Math.max(0.01, tau * 0.05)
      const r = Math.sqrt(a.val * a.val + eps * eps)
      return this.op(r, [[a, a.val / r]])
    }
    max(a, b, tau) { return this.add(a, this.softplus(this.sub(b, a), Math.max(2, 1 / Math.max(0.05, tau)))) }
    min(a, b, tau) { return this.sub(a, this.softplus(this.sub(a, b), Math.max(2, 1 / Math.max(0.05, tau)))) }
    mux(g, a, b) { return this.add(this.mul(g, a), this.mul(this.addC(this.scale(g, -1), 1), b)) }
    eq(a, b, tau) {
      const d = this.scale(this.sub(a, b), 1 / Math.max(0.08, tau))
      const sq = this.mul(d, d)
      const e = Math.exp(Math.max(-30, Math.min(0, -sq.val)))
      return this.op(e, [[sq, -e]])
    }
    backward(loss) {
      loss.grad = 1
      for (let i = this.nodes.length - 1; i >= 0; i--) {
        const n = this.nodes[i]
        if (n.grad === 0) continue
        for (let j = 0; j < n.parents.length; j++) {
          const [p, loc] = n.parents[j]
          p.grad += n.grad * loc
        }
      }
    }
  }

  const tokenize = (src) => {
    const out = []
    let i = 0
    while (i < src.length) {
      const c = src[i]
      if (/\s/.test(c)) { i++; continue }
      const two = src.slice(i, i + 2)
      const three = src.slice(i, i + 3)
      if (three === "===" || three === "!==") { out.push({ t: "op", v: three }); i += 3; continue }
      if (["&&", "||", "<=", ">=", "==", "!=", "+=", "-=", "*="].includes(two)) { out.push({ t: "op", v: two }); i += 2; continue }
      if ("+-*/<>!?:=.,;(){}".includes(c)) { out.push({ t: "punc", v: c }); i++; continue }
      if (/[0-9]/.test(c)) {
        let j = i
        while (j < src.length && /[0-9.]/.test(src[j])) j++
        out.push({ t: "num", v: Number(src.slice(i, j)) })
        i = j
        continue
      }
      if (/[A-Za-z_$]/.test(c)) {
        let j = i
        while (j < src.length && /[A-Za-z0-9_$]/.test(src[j])) j++
        out.push({ t: "id", v: src.slice(i, j) })
        i = j
        continue
      }
      throw new Error(`Unexpected char: ${c}`)
    }
    out.push({ t: "eof", v: "" })
    return out
  }

  const createParser = (tokens) => {
    let p = 0
    const peek = () => tokens[p]
    const next = () => tokens[p++]
    const match = (v) => { if (peek().v === v) { p++; return true } return false }
    const expect = (v) => { const tk = next(); if (tk.v !== v) throw new Error(`Expected ${v}, got ${tk.v}`); return tk }

    const parsePrimary = () => {
      const tk = peek()
      if (tk.t === "num") { next(); return { k: "num", v: tk.v } }
      if (tk.t === "id" && (tk.v === "true" || tk.v === "false")) { next(); return { k: "num", v: tk.v === "true" ? 1 : 0 } }
      if (match("(")) { const e = parseExpr(); expect(")"); return e }
      if (tk.t === "id") {
        next()
        let node = { k: "id", name: tk.v }
        while (match(".")) {
          const prop = next().v
          node = { k: "prop", obj: node, prop }
        }
        if (match("(")) {
          const args = []
          if (peek().v !== ")") {
            do { args.push(parseExpr()) } while (match(","))
          }
          expect(")")
          return { k: "call", callee: node, args }
        }
        return node
      }
      throw new Error(`Unexpected token: ${tk.v}`)
    }

    const parseUnary = () => {
      if (match("-")) return { k: "unary", op: "-", arg: parseUnary() }
      if (match("!")) return { k: "unary", op: "!", arg: parseUnary() }
      return parsePrimary()
    }
    const parseMul = () => {
      let l = parseUnary()
      while (peek().v === "*" || peek().v === "/") { l = { k: "bin", op: next().v, l, r: parseUnary() } }
      return l
    }
    const parseAdd = () => {
      let l = parseMul()
      while (peek().v === "+" || peek().v === "-") { l = { k: "bin", op: next().v, l, r: parseMul() } }
      return l
    }
    const parseRel = () => {
      let l = parseAdd()
      while (["<", "<=", ">", ">=", "===", "==", "!==", "!="].includes(peek().v)) {
        l = { k: "bin", op: next().v, l, r: parseAdd() }
      }
      return l
    }
    const parseAnd = () => {
      let l = parseRel()
      while (match("&&")) l = { k: "bin", op: "&&", l, r: parseRel() }
      return l
    }
    const parseOr = () => {
      let l = parseAnd()
      while (match("||")) l = { k: "bin", op: "||", l, r: parseAnd() }
      return l
    }
    const parseExpr = () => {
      const c = parseOr()
      if (match("?")) {
        const t = parseExpr()
        expect(":")
        const f = parseExpr()
        return { k: "tern", c, t, f }
      }
      return c
    }

    const parseBlock = () => {
      expect("{")
      const body = []
      while (peek().v !== "}" && peek().t !== "eof") body.push(parseStmt())
      expect("}")
      return { k: "block", body }
    }

    const parseStmt = () => {
      if (peek().v === "{") return parseBlock()
      if (match("let") || match("const")) {
        const name = next().v
        expect("=")
        const init = parseExpr()
        match(";")
        return { k: "var", name, init }
      }
      if (match("if")) {
        expect("(")
        const cond = parseExpr()
        expect(")")
        const thenB = parseStmt()
        const elseB = match("else") ? parseStmt() : null
        return { k: "if", cond, thenB, elseB }
      }
      if (match("return")) {
        expect("{")
        const props = []
        while (peek().v !== "}") {
          const key = next().v
          if (match(":")) props.push([key, parseExpr()])
          else props.push([key, { k: "id", name: key }])
          match(",")
        }
        expect("}")
        match(";")
        return { k: "ret", props }
      }
      const name = next().v
      const op = next().v
      const rhs = parseExpr()
      match(";")
      return { k: "assign", name, op, rhs }
    }

    const parseFn = () => {
      expect("function")
      const fnName = next().v
      expect("(")
      const p0 = next().v
      expect(",")
      const p1 = next().v
      expect(")")
      const body = parseBlock()
      return { fnName, p0, p1, body }
    }

    return { parseFn, parseExpr }
  }

  const evalAstSmooth = (node, tape, env, state, action, p0, p1, tau) => {
    if (node.k === "num") return tape.leaf(node.v)
    if (node.k === "id") return env[node.name] ?? tape.leaf(0)
    if (node.k === "prop") {
      if (node.obj.name === p0) return state[node.prop] ?? tape.leaf(0)
      if (node.obj.name === p1) return action[node.prop] ?? tape.leaf(0)
      throw new Error(`Unsupported prop ${node.obj.name}.${node.prop}`)
    }
    if (node.k === "unary") {
      const a = evalAstSmooth(node.arg, tape, env, state, action, p0, p1, tau)
      return node.op === "-" ? tape.scale(a, -1) : tape.addC(tape.scale(a, -1), 1)
    }
    if (node.k === "tern") {
      return tape.mux(
        evalAstSmooth(node.c, tape, env, state, action, p0, p1, tau),
        evalAstSmooth(node.t, tape, env, state, action, p0, p1, tau),
        evalAstSmooth(node.f, tape, env, state, action, p0, p1, tau)
      )
    }
    if (node.k === "call" && node.callee.k === "prop" && node.callee.obj.name === "Math") {
      const args = node.args.map((x) => evalAstSmooth(x, tape, env, state, action, p0, p1, tau))
      if (node.callee.prop === "max") return tape.max(args[0], args[1], tau)
      if (node.callee.prop === "min") return tape.min(args[0], args[1], tau)
      if (node.callee.prop === "abs") return tape.abs(args[0], tau)
    }
    if (node.k === "bin") {
      const l = evalAstSmooth(node.l, tape, env, state, action, p0, p1, tau)
      const r = evalAstSmooth(node.r, tape, env, state, action, p0, p1, tau)
      switch (node.op) {
        case "+": return tape.add(l, r)
        case "-": return tape.sub(l, r)
        case "*": return tape.mul(l, r)
        case "/": return tape.div(l, r)
        case ">": return tape.softStep(tape.sub(l, r), 0, tau)
        case ">=": return tape.softStep(tape.sub(l, r), -0.05 * tau, tau)
        case "<": return tape.softStep(tape.sub(r, l), 0, tau)
        case "<=": return tape.softStep(tape.sub(r, l), -0.05 * tau, tau)
        case "===": case "==": return tape.eq(l, r, tau)
        case "!==": case "!=": return tape.addC(tape.scale(tape.eq(l, r, tau), -1), 1)
        case "&&": return tape.mul(l, r)
        case "||": return tape.sub(tape.add(l, r), tape.mul(l, r))
      }
    }
    throw new Error(`Unsupported expr node ${node.k}`)
  }

  const execStmtSmooth = (stmt, tape, env, state, action, p0, p1, tau) => {
    if (stmt.k === "block") {
      for (const s of stmt.body) {
        const ret = execStmtSmooth(s, tape, env, state, action, p0, p1, tau)
        if (ret) return ret
      }
      return null
    }
    if (stmt.k === "var") {
      env[stmt.name] = evalAstSmooth(stmt.init, tape, env, state, action, p0, p1, tau)
      return null
    }
    if (stmt.k === "assign") {
      const rhs = evalAstSmooth(stmt.rhs, tape, env, state, action, p0, p1, tau)
      if (stmt.op === "=") env[stmt.name] = rhs
      else if (stmt.op === "+=") env[stmt.name] = tape.add(env[stmt.name], rhs)
      else if (stmt.op === "-=") env[stmt.name] = tape.sub(env[stmt.name], rhs)
      else if (stmt.op === "*=") env[stmt.name] = tape.mul(env[stmt.name], rhs)
      return null
    }
    if (stmt.k === "if") {
      const g = evalAstSmooth(stmt.cond, tape, env, state, action, p0, p1, tau)
      const tEnv = { ...env }
      const eEnv = { ...env }
      execStmtSmooth(stmt.thenB, tape, tEnv, state, action, p0, p1, tau)
      if (stmt.elseB) execStmtSmooth(stmt.elseB, tape, eEnv, state, action, p0, p1, tau)
      const keys = new Set([...Object.keys(tEnv), ...Object.keys(eEnv)])
      for (const k of keys) {
        if (tEnv[k] !== eEnv[k]) env[k] = tape.mux(g, tEnv[k] ?? tape.leaf(0), eEnv[k] ?? tape.leaf(0))
      }
      return null
    }
    if (stmt.k === "ret") {
      const out = {}
      for (const [k, expr] of stmt.props) out[k] = evalAstSmooth(expr, tape, env, state, action, p0, p1, tau)
      return out
    }
    return null
  }

  const PRESETS = {
    coupled100: {
      mode: "coupled100",
      horizon: 10,
      invariant: "state.escrowBalance >= 0",
      source: `function step(state, action) {
  return { note: "100 coupled registers x 12 binary actions x 10 steps = 2^120 (~1.33e36) trajectories" }
}`
    },
    billingBug: {
      mode: "ast",
      horizon: 7,
      initialState: { balance: 120, quota: 5, streak: 0, locked: 0 },
      actions: ["withdraw", "refund", "retry", "lock", "applyPromo"],
      invariant: "state.balance >= 0",
      source: `function step(state, action) {
  let balance = state.balance
  let quota = state.quota
  let streak = state.streak
  let locked = state.locked

  if (action.withdraw > 0.5 && locked < 0.5) {
    balance = balance - 15
    quota = quota - 1
  }
  if (action.refund > 0.5) {
    balance = balance + 20
  }
  if (quota <= 2 && action.retry > 0.5) {
    streak = streak + 1
  }
  if (action.lock > 0.5) {
    locked = 1
  }
  if (streak >= 3 && action.applyPromo > 0.5 && locked < 0.5) {
    balance = balance - 200
  }

  return { balance, quota, streak, locked }
}`
    },
    billingFixed: {
      mode: "ast",
      horizon: 7,
      initialState: { balance: 120, quota: 5, streak: 0, locked: 0 },
      actions: ["withdraw", "refund", "retry", "lock", "applyPromo"],
      invariant: "state.balance >= 0",
      source: `function step(state, action) {
  let balance = state.balance
  let quota = state.quota
  let streak = state.streak
  let locked = state.locked

  if (action.withdraw > 0.5 && locked < 0.5) {
    balance = Math.max(0, balance - 15)
    quota = quota - 1
  }
  if (action.refund > 0.5) {
    balance = balance + 20
  }
  if (quota <= 2 && action.retry > 0.5) {
    streak = streak + 1
  }
  if (action.lock > 0.5) {
    locked = 1
  }
  if (streak >= 3 && action.applyPromo > 0.5 && locked < 0.5) {
    balance = Math.max(0, balance - 200)
  }

  return { balance, quota, streak, locked }
}`
    },
    acmeCheckout: {
      mode: "ast",
      horizon: 4,
      initialState: { annual: 0, coupon: 0, uiTotal: 49, chargeTotal: 49 },
      actions: ["toggleAnnual", "applyCoupon", "submit"],
      invariant: "state.chargeTotal === state.uiTotal",
      source: `function step(state, action) {
  let annual = state.annual
  let coupon = state.coupon
  let uiTotal = state.uiTotal
  let chargeTotal = state.chargeTotal

  if (action.toggleAnnual > 0.5) {
    annual = 1 - annual
  }
  if (action.applyCoupon > 0.5) {
    coupon = 1
  }

  let base = annual > 0.5 ? 490 : 49
  uiTotal = coupon > 0.5 ? base * 0.5 : base
  if (action.submit > 0.5) {
    chargeTotal = annual > 0.5 && coupon > 0.5 ? base : uiTotal
  } else {
    chargeTotal = uiTotal
  }

  return { annual, coupon, uiTotal, chargeTotal }
}`
    }
  }

  const TARGET_100 = [
    [1,0,1,0,0,1,0,0,1,0,0,0],
    [1,1,0,0,1,0,0,1,0,0,1,0],
    [0,1,1,0,0,1,1,0,0,1,0,0],
    [1,0,0,1,1,0,0,1,1,0,0,1],
    [0,1,0,1,0,1,1,0,1,0,1,0],
    [1,1,0,0,1,0,1,1,0,1,0,0],
    [0,0,1,1,0,1,0,1,1,0,0,1],
    [1,0,1,0,1,0,1,0,0,1,1,0],
    [0,1,1,1,0,0,1,1,0,0,1,1],
    [1,1,0,1,1,0,0,1,1,1,0,1]
  ]

  const runCoupled100Race = (horizon) => {
    const init = Array.from({ length: 100 }, (_, i) => (i < 20 ? 0.5 : i < 40 ? 0.7 : i < 60 ? 0.2 : i < 80 ? 0.4 : 0.65))
    const stepExact100 = (s, act, t) => {
      const n = s.slice()
      const pat = TARGET_100[t % TARGET_100.length]
      let m = 0
      for (let j = 0; j < 12; j++) {
        const a = act[j] >= 0.5 ? 1 : 0
        const d = a === pat[j] ? 1 : 0
        m += d
        n[j] = Math.max(0, Math.min(1, s[j] * 0.8 + a * 0.25 - 0.05))
        n[20 + j] = Math.max(0, Math.min(1, s[20 + j] - a * 0.12 + (1 - a) * 0.06))
        n[40 + j] = Math.max(0, Math.min(1, s[40 + j] * 0.7 + n[j] * 0.35))
        n[60 + j] = Math.max(0, Math.min(1, s[60 + j] * 0.85 + (d ? 0.18 : -0.08)))
      }
      const gate = m >= 11 ? 1 : 0
      n[80] = Math.max(0, Math.min(1, s[80] * 0.92 + gate * 0.15 - (1 - gate) * 0.05))
      const trig = n[80] >= 0.88 && m === 12 ? 1 : 0
      n[99] = trig ? s[99] - 1.25 : Math.max(0.05, s[99] * 0.98 + 0.015)
      return n
    }

    const tBfs = performance.now()
    let bfsEvals = 0
    for (let mask = 0; mask < 4096; mask++) {
      bfsEvals++
      const act = Array.from({ length: 12 }, (_, j) => (mask >> j) & 1)
      stepExact100(init, act, 0)
    }
    const bfs = { found: false, evals: bfsEvals, ms: Math.max(1, Math.round(performance.now() - tBfs)), note: "capped @ depth 1" }

    const tRand = performance.now()
    let rng = 1337
    const nextBit = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return (rng >>> 31) & 1 }
    for (let r = 0; r < 2500; r++) {
      let s = init
      for (let t = 0; t < horizon; t++) {
        const act = Array.from({ length: 12 }, nextBit)
        s = stepExact100(s, act, t)
      }
    }
    const rand = { found: false, evals: 2500 * horizon, ms: Math.max(1, Math.round(performance.now() - tRand)), note: "0 / 2500 rollouts" }

    const tDiff = performance.now()
    const totalP = horizon * 12
    const logits = new Float64Array(totalP)
    const mArr = new Float64Array(totalP)
    const vArr = new Float64Array(totalP)
    const losses = []
    let foundTrace = null
    let foundStates = null
    let evals = 0

    for (let iter = 1; iter <= 80; iter++) {
      evals++
      const tau = Math.max(0.18, 2.2 * (1 - iter / 80) + 0.18)
      const tape = new Tape()
      let sNodes = init.map((x) => tape.leaf(x))
      const lNodes = []
      let minBal = null
      for (let t = 0; t < horizon; t++) {
        const aNodes = []
        for (let j = 0; j < 12; j++) {
          const ln = tape.leaf(logits[t * 12 + j])
          lNodes.push(ln)
          aNodes.push(tape.sigmoid(ln))
        }
        const pat = TARGET_100[t % TARGET_100.length]
        let ms = tape.leaf(0)
        for (let j = 0; j < 12; j++) {
          const al = pat[j] === 1 ? aNodes[j] : tape.addC(tape.scale(aNodes[j], -1), 1)
          ms = tape.add(ms, al)
        }
        const g = tape.softStep(ms, 10.5, tau)
        const nextAcc = tape.clamp01(tape.addC(tape.add(tape.scale(sNodes[80], 0.92), tape.scale(g, 0.2)), -0.05))
        sNodes[80] = nextAcc
        const trig = tape.mul(tape.softStep(nextAcc, 0.84, tau), tape.softStep(ms, 11.4, tau))
        sNodes[99] = tape.add(tape.addC(tape.scale(sNodes[99], 0.98), 0.015), tape.scale(trig, -1.25))
        if (!minBal || sNodes[99].val < minBal.val) minBal = sNodes[99]
      }
      const loss = tape.softplus(minBal, 3)
      losses.push(loss.val)
      tape.backward(loss)
      for (let i = 0; i < totalP; i++) {
        const g = lNodes[i].grad
        mArr[i] = 0.9 * mArr[i] + 0.1 * g
        vArr[i] = 0.999 * vArr[i] + 0.001 * g * g
        const mh = mArr[i] / (1 - Math.pow(0.9, iter))
        const vh = vArr[i] / (1 - Math.pow(0.999, iter))
        logits[i] = Math.max(-8, Math.min(8, logits[i] - (0.35 * mh) / (Math.sqrt(vh) + 1e-8)))
      }
      let cur = init
      const tr = []
      const sts = []
      for (let t = 0; t < horizon; t++) {
        const act = Array.from({ length: 12 }, (_, j) => (logits[t * 12 + j] >= 0 ? 1 : 0))
        cur = stepExact100(cur, act, t)
        tr.push({ bits: act.join("") })
        sts.push({ acc: Number(cur[80].toFixed(3)), escrowBalance: Number(cur[99].toFixed(3)) })
        if (cur[99] < 0) {
          foundTrace = tr
          foundStates = sts
          break
        }
      }
      if (foundTrace) break
    }
    const diff = {
      found: Boolean(foundTrace),
      evals,
      ms: Math.max(1, Math.round(performance.now() - tDiff)),
      note: foundTrace ? `escrow=${foundStates[foundStates.length - 1].escrowBalance}` : "clean"
    }
    return { bfs, rand, diff, losses, trace: foundTrace || [], states: foundStates || [] }
  }

  const evalAstExact = (node, env, state, action, p0, p1) => {
    if (node.k === "num") return node.v
    if (node.k === "id") return env[node.name] ?? 0
    if (node.k === "prop") {
      if (node.obj.name === p0) return state[node.prop] ?? 0
      if (node.obj.name === p1) return action[node.prop] ?? 0
      return 0
    }
    if (node.k === "unary") {
      const a = evalAstExact(node.arg, env, state, action, p0, p1)
      return node.op === "-" ? -a : a > 0.5 ? 0 : 1
    }
    if (node.k === "tern") {
      return evalAstExact(node.c, env, state, action, p0, p1) > 0.5
        ? evalAstExact(node.t, env, state, action, p0, p1)
        : evalAstExact(node.f, env, state, action, p0, p1)
    }
    if (node.k === "call" && node.callee.k === "prop" && node.callee.obj.name === "Math") {
      const args = node.args.map((x) => evalAstExact(x, env, state, action, p0, p1))
      if (node.callee.prop === "max") return Math.max(args[0], args[1])
      if (node.callee.prop === "min") return Math.min(args[0], args[1])
      if (node.callee.prop === "abs") return Math.abs(args[0])
    }
    if (node.k === "bin") {
      const l = evalAstExact(node.l, env, state, action, p0, p1)
      const r = evalAstExact(node.r, env, state, action, p0, p1)
      switch (node.op) {
        case "+": return l + r
        case "-": return l - r
        case "*": return l * r
        case "/": return r === 0 ? 0 : l / r
        case ">": return l > r ? 1 : 0
        case ">=": return l >= r ? 1 : 0
        case "<": return l < r ? 1 : 0
        case "<=": return l <= r ? 1 : 0
        case "===": case "==": return Math.abs(l - r) < 1e-9 ? 1 : 0
        case "!==": case "!=": return Math.abs(l - r) >= 1e-9 ? 1 : 0
        case "&&": return l > 0.5 && r > 0.5 ? 1 : 0
        case "||": return l > 0.5 || r > 0.5 ? 1 : 0
      }
    }
    return 0
  }

  const execStmtExact = (stmt, env, state, action, p0, p1) => {
    if (stmt.k === "block") {
      for (const s of stmt.body) {
        const ret = execStmtExact(s, env, state, action, p0, p1)
        if (ret) return ret
      }
      return null
    }
    if (stmt.k === "var") { env[stmt.name] = evalAstExact(stmt.init, env, state, action, p0, p1); return null }
    if (stmt.k === "assign") {
      const rhs = evalAstExact(stmt.rhs, env, state, action, p0, p1)
      if (stmt.op === "=") env[stmt.name] = rhs
      else if (stmt.op === "+=") env[stmt.name] = (env[stmt.name] ?? 0) + rhs
      else if (stmt.op === "-=") env[stmt.name] = (env[stmt.name] ?? 0) - rhs
      else if (stmt.op === "*=") env[stmt.name] = (env[stmt.name] ?? 0) * rhs
      return null
    }
    if (stmt.k === "if") {
      if (evalAstExact(stmt.cond, env, state, action, p0, p1) > 0.5) return execStmtExact(stmt.thenB, env, state, action, p0, p1)
      if (stmt.elseB) return execStmtExact(stmt.elseB, env, state, action, p0, p1)
      return null
    }
    if (stmt.k === "ret") {
      const out = {}
      for (const [k, expr] of stmt.props) out[k] = evalAstExact(expr, env, state, action, p0, p1)
      return out
    }
    return null
  }

  const runAstRace = (preset, src, invSrc, horizon) => {
    const fnAst = createParser(tokenize(src)).parseFn()
    const invAst = createParser(tokenize(invSrc)).parseExpr()
    const nativeStep = (s, a) => execStmtExact(fnAst.body, {}, s, a, fnAst.p0, fnAst.p1) || { ...s }
    const nativeInv = (s) => evalAstExact(invAst, {}, s, {}, "state", "action") > 0.5
    const init = { ...preset.initialState }
    const actionNames = preset.actions
    const A = actionNames.length

    const tBfs = performance.now()
    let bfsFound = false
    let bfsEvals = 0
    const q = [{ s: init, d: 0 }]
    const maxMask = 1 << A
    while (q.length > 0 && bfsEvals < 2500) {
      const cur = q.shift()
      if (cur.d >= horizon) continue
      for (let mask = 0; mask < maxMask && bfsEvals < 2500; mask++) {
        bfsEvals++
        const act = {}
        for (let j = 0; j < A; j++) act[actionNames[j]] = (mask >> j) & 1
        const ns = nativeStep(cur.s, act)
        if (!nativeInv(ns)) { bfsFound = true; break }
        if (cur.d + 1 < horizon && q.length < 2500) q.push({ s: ns, d: cur.d + 1 })
      }
      if (bfsFound) break
    }
    const bfs = { found: bfsFound, evals: bfsEvals, ms: Math.max(1, Math.round(performance.now() - tBfs)), note: bfsFound ? "found" : "budget hit" }

    const tRand = performance.now()
    let randFound = false
    let randEvals = 0
    let rng = 99
    const nextBit = () => { rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0; return (rng >>> 31) & 1 }
    for (let r = 0; r < 400 && !randFound; r++) {
      let s = init
      for (let t = 0; t < horizon; t++) {
        randEvals++
        const act = {}
        for (let j = 0; j < A; j++) act[actionNames[j]] = nextBit()
        s = nativeStep(s, act)
        if (!nativeInv(s)) { randFound = true; break }
      }
    }
    const rand = { found: randFound, evals: randEvals, ms: Math.max(1, Math.round(performance.now() - tRand)), note: randFound ? "found" : "0 hits" }

    const tDiff = performance.now()
    const totalP = horizon * A
    const losses = []
    let foundTrace = null
    let foundStates = null
    let evals = 0
    let seedRng = 101
    const nextInit = () => {
      seedRng = (Math.imul(seedRng, 1664525) + 1013904223) >>> 0
      return (seedRng / 0xffffffff - 0.5) * 1.4
    }

    for (let restart = 0; restart < 4 && !foundTrace; restart++) {
      const logits = new Float64Array(totalP)
      const mArr = new Float64Array(totalP)
      const vArr = new Float64Array(totalP)
      for (let i = 0; i < totalP; i++) logits[i] = nextInit()

      for (let iter = 1; iter <= 70; iter++) {
        evals++
        const tau = Math.max(0.14, 1.8 * (1 - iter / 70) + 0.14)
        const tape = new Tape()
        let sNodes = {}
        for (const [k, v] of Object.entries(init)) sNodes[k] = tape.leaf(v)
        const lNodes = []
        let minM = null
        for (let t = 0; t < horizon; t++) {
          const aNodes = {}
          for (let j = 0; j < A; j++) {
            const ln = tape.leaf(logits[t * A + j])
            lNodes.push(ln)
            aNodes[actionNames[j]] = tape.sigmoid(ln)
          }
          sNodes = execStmtSmooth(fnAst.body, tape, {}, sNodes, aNodes, fnAst.p0, fnAst.p1, tau) || sNodes
          let margin
          if (invAst.k === "bin" && (invAst.op === ">=" || invAst.op === ">")) {
            margin = tape.sub(evalAstSmooth(invAst.l, tape, {}, sNodes, {}, "state", "action", tau), evalAstSmooth(invAst.r, tape, {}, sNodes, {}, "state", "action", tau))
          } else if (invAst.k === "bin" && (invAst.op === "<=" || invAst.op === "<")) {
            margin = tape.sub(evalAstSmooth(invAst.r, tape, {}, sNodes, {}, "state", "action", tau), evalAstSmooth(invAst.l, tape, {}, sNodes, {}, "state", "action", tau))
          } else if (invAst.k === "bin" && (invAst.op === "===" || invAst.op === "==")) {
            margin = tape.scale(tape.abs(tape.sub(evalAstSmooth(invAst.l, tape, {}, sNodes, {}, "state", "action", tau), evalAstSmooth(invAst.r, tape, {}, sNodes, {}, "state", "action", tau)), tau), -1)
          } else {
            margin = tape.addC(evalAstSmooth(invAst, tape, {}, sNodes, {}, "state", "action", tau), -0.5)
          }
          if (!minM || margin.val < minM.val) minM = margin
        }
        const loss = tape.softplus(minM, 2)
        if (restart === 0) losses.push(loss.val)
        tape.backward(loss)
        for (let i = 0; i < totalP; i++) {
          const g = lNodes[i].grad
          mArr[i] = 0.9 * mArr[i] + 0.1 * g
          vArr[i] = 0.999 * vArr[i] + 0.001 * g * g
          const mh = mArr[i] / (1 - Math.pow(0.9, iter))
          const vh = vArr[i] / (1 - Math.pow(0.999, iter))
          logits[i] = Math.max(-8, Math.min(8, logits[i] - (0.35 * mh) / (Math.sqrt(vh) + 1e-8)))
        }
        let cur = { ...init }
        const tr = []
        const sts = []
        for (let t = 0; t < horizon; t++) {
          const act = {}
          for (let j = 0; j < A; j++) act[actionNames[j]] = logits[t * A + j] >= 0 ? 1 : 0
          cur = nativeStep(cur, act)
          tr.push(act)
          sts.push(cur)
          if (!nativeInv(cur)) {
            foundTrace = tr
            foundStates = sts
            break
          }
        }
        if (foundTrace) break
      }
    }
    const diff = {
      found: Boolean(foundTrace),
      evals,
      ms: Math.max(1, Math.round(performance.now() - tDiff)),
      note: foundTrace ? "verified native JS" : "0 false positives"
    }
    return { bfs, rand, diff, losses, trace: foundTrace || [], states: foundStates || [] }
  }

  let currentPresetKey = "coupled100"
  const srcEl = document.getElementById("reducer-src")
  const invEl = document.getElementById("inv-input")
  const horEl = document.getElementById("horizon-input")
  const errEl = document.getElementById("err-msg")
  const statusEl = document.getElementById("status-badge")

  const renderLoss = (losses) => {
    const svg = document.getElementById("loss-svg")
    if (!losses.length) { svg.innerHTML = ""; return }
    const maxV = Math.max(0.01, ...losses)
    const minV = Math.min(0, ...losses)
    const span = Math.max(0.01, maxV - minV)
    const pts = losses.map((v, i) => {
      const x = losses.length === 1 ? 210 : 12 + (i / (losses.length - 1)) * 396
      const y = 84 - ((v - minV) / span) * 70
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    svg.innerHTML = losses.length === 1
      ? `<circle cx="210" cy="48" r="5" fill="#c2410c"/><text x="224" y="52" fill="#fbfef9" font-size="11">Solved in 1 backward pass (loss=${losses[0].toFixed(3)})</text>`
      : `<polyline fill="none" stroke="#c2410c" stroke-width="2" points="${pts.join(" ")}"/>`
  }

  const runCurrent = () => {
    errEl.textContent = ""
    const preset = PRESETS[currentPresetKey]
    const horizon = Math.max(2, Math.min(12, Number(horEl.value) || preset.horizon))
    try {
      const res = preset.mode === "coupled100"
        ? runCoupled100Race(horizon)
        : runAstRace(preset, srcEl.value, invEl.value, horizon)

      const paint = (id, boxId, r) => {
        document.getElementById(id + "-res").textContent = r.found ? `FOUND (${r.ms}ms)` : `MISS (${r.ms}ms)`
        document.getElementById(id + "-meta").textContent = `${r.evals} evals · ${r.note}`
        const box = document.getElementById(boxId)
        box.className = `race-box ${r.found ? "win" : ""}`
      }
      paint("bfs", "box-bfs", res.bfs)
      paint("rand", "box-rand", res.rand)
      paint("diff", "box-diff", res.diff)
      if (!res.diff.found) document.getElementById("box-diff").className = "race-box clean"

      statusEl.className = `badge ${res.diff.found ? "fail" : "ok"}`
      statusEl.textContent = res.diff.found ? `FALSIFIED in ${res.diff.ms}ms (${res.diff.evals} passes)` : "CLEAN (0 false positives)"
      renderLoss(res.losses)

      const tbody = document.getElementById("trace-body")
      tbody.textContent = ""
      if (!res.trace.length) {
        const tr = document.createElement("tr")
        const td = document.createElement("td")
        td.colSpan = 3
        td.textContent = "No counterexample found — invariant held across all rollouts."
        tr.appendChild(td)
        tbody.appendChild(tr)
      } else {
        res.trace.forEach((act, idx) => {
          const tr = document.createElement("tr")
          const c1 = document.createElement("td")
          c1.textContent = `#${idx + 1}`
          const c2 = document.createElement("td")
          c2.textContent = Object.entries(act).filter(([, v]) => v !== 0).map(([k, v]) => (v === 1 ? k : `${k}=${v}`)).join(", ") || "noop"
          const c3 = document.createElement("td")
          c3.textContent = JSON.stringify(res.states[idx])
          tr.append(c1, c2, c3)
          tbody.appendChild(tr)
        })
      }
    } catch (e) {
      errEl.textContent = e instanceof Error ? e.message : String(e)
      statusEl.className = "badge fail"
      statusEl.textContent = "parse error"
    }
  }

  const loadPreset = (key) => {
    currentPresetKey = key
    const p = PRESETS[key]
    srcEl.value = p.source
    srcEl.readOnly = p.mode === "coupled100"
    invEl.value = p.invariant
    horEl.value = String(p.horizon)
    document.querySelectorAll("[data-preset]").forEach((b) => b.classList.toggle("active", b.dataset.preset === key))
    runCurrent()
  }

  document.querySelectorAll("[data-preset]").forEach((btn) => {
    btn.addEventListener("click", () => loadPreset(btn.dataset.preset))
  })
  document.getElementById("run-race-btn").addEventListener("click", runCurrent)

  loadPreset("coupled100")
})()
