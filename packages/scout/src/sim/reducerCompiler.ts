import ts from "typescript"
import { AutogradTape, type TapeNode } from "./diffCheck.ts"

export interface ActionFieldSpec {
  readonly name: string
  readonly kind: "bool" | "unit" | "range"
  readonly min?: number
  readonly max?: number
}

export interface CompiledReducer {
  readonly stateKeys: readonly string[]
  readonly evalExact: (state: Record<string, number>, action: Record<string, number>) => Record<string, number>
  readonly evalSmooth: (
    tape: AutogradTape,
    state: Record<string, TapeNode>,
    action: Record<string, TapeNode>,
    tau: number
  ) => Record<string, TapeNode>
  readonly evalNative: (state: Record<string, number>, action: Record<string, number>) => Record<string, number>
}

export interface FalsifyReducerOptions {
  readonly source: string
  readonly initialState: Record<string, number>
  readonly actionFields: readonly ActionFieldSpec[]
  readonly invariantExpr: string
  readonly horizon: number
  readonly steps?: number
  readonly restarts?: number
  readonly lr?: number
  readonly seed?: number
}

export interface FalsifyReducerResult {
  readonly found: boolean
  readonly verifiedNative: boolean
  readonly durationMs: number
  readonly evaluations: number
  readonly restartsUsed: number
  readonly trace?: readonly Record<string, number>[]
  readonly finalState?: Record<string, number>
}

const findReducerBody = (sf: ts.SourceFile): { body: ts.Block; stateParam: string; actionParam: string } => {
  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.body) {
      const p0 = stmt.parameters[0]?.name.getText(sf) ?? "state"
      const p1 = stmt.parameters[1]?.name.getText(sf) ?? "action"
      return { body: stmt.body, stateParam: p0, actionParam: p1 }
    }
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (decl.initializer && (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer))) {
          const fn = decl.initializer
          if (ts.isBlock(fn.body)) {
            const p0 = fn.parameters[0]?.name.getText(sf) ?? "state"
            const p1 = fn.parameters[1]?.name.getText(sf) ?? "action"
            return { body: fn.body, stateParam: p0, actionParam: p1 }
          }
        }
      }
    }
  }
  throw new Error("Could not find a reducer function(state, action) { ... } in source")
}

const smoothMux = (tape: AutogradTape, gate: TapeNode, a: TapeNode, b: TapeNode): TapeNode => {
  const oneMinusG = tape.addConst(tape.scale(gate, -1), 1)
  return tape.add(tape.mul(gate, a), tape.mul(oneMinusG, b))
}

const smoothEq = (tape: AutogradTape, a: TapeNode, b: TapeNode, tau: number): TapeNode => {
  const diff = tape.sub(a, b)
  const scaled = tape.scale(diff, 1 / Math.max(0.08, tau))
  const sq = tape.mul(scaled, scaled)
  const negSq = Math.max(-30, Math.min(0, -sq.val))
  const e = Math.exp(negSq)
  return tape.op(e, [[sq, -e]])
}

const smoothDiv = (tape: AutogradTape, a: TapeNode, b: TapeNode): TapeNode => {
  const denom = Math.abs(b.val) < 1e-4 ? (b.val >= 0 ? 1e-4 : -1e-4) : b.val
  return tape.op(a.val / denom, [
    [a, 1 / denom],
    [b, -a.val / (denom * denom)]
  ])
}

const smoothAbs = (tape: AutogradTape, a: TapeNode, tau: number): TapeNode => {
  const eps = Math.max(0.01, tau * 0.05)
  const r = Math.sqrt(a.val * a.val + eps * eps)
  return tape.op(r, [[a, a.val / r]])
}

const smoothMax = (tape: AutogradTape, a: TapeNode, b: TapeNode, tau: number): TapeNode => {
  const diff = tape.sub(b, a)
  return tape.add(a, tape.softplus(diff, Math.max(2, 1 / Math.max(0.05, tau))))
}

const smoothMin = (tape: AutogradTape, a: TapeNode, b: TapeNode, tau: number): TapeNode => {
  const diff = tape.sub(a, b)
  return tape.sub(a, tape.softplus(diff, Math.max(2, 1 / Math.max(0.05, tau))))
}

const evalExprExact = (
  expr: ts.Expression,
  env: Record<string, number>,
  state: Record<string, number>,
  action: Record<string, number>,
  stateParam: string,
  actionParam: string
): number => {
  if (ts.isParenthesizedExpression(expr)) {
    return evalExprExact(expr.expression, env, state, action, stateParam, actionParam)
  }
  if (ts.isNumericLiteral(expr)) return Number(expr.text)
  if (expr.kind === ts.SyntaxKind.TrueKeyword) return 1
  if (expr.kind === ts.SyntaxKind.FalseKeyword) return 0
  if (ts.isIdentifier(expr)) {
    const name = expr.text
    if (name in env) return env[name]!
    throw new Error(`Unknown identifier in reducer: ${name}`)
  }
  if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)) {
    const root = expr.expression.text
    const prop = expr.name.text
    if (root === stateParam) return state[prop] ?? 0
    if (root === actionParam) return action[prop] ?? 0
    throw new Error(`Unsupported property access: ${root}.${prop}`)
  }
  if (ts.isPrefixUnaryExpression(expr)) {
    const v = evalExprExact(expr.operand, env, state, action, stateParam, actionParam)
    if (expr.operator === ts.SyntaxKind.MinusToken) return -v
    if (expr.operator === ts.SyntaxKind.PlusToken) return +v
    if (expr.operator === ts.SyntaxKind.ExclamationToken) return v > 0.5 ? 0 : 1
    throw new Error(`Unsupported unary operator: ${ts.SyntaxKind[expr.operator]}`)
  }
  if (ts.isConditionalExpression(expr)) {
    const c = evalExprExact(expr.condition, env, state, action, stateParam, actionParam)
    return c > 0.5
      ? evalExprExact(expr.whenTrue, env, state, action, stateParam, actionParam)
      : evalExprExact(expr.whenFalse, env, state, action, stateParam, actionParam)
  }
  if (ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression)) {
    const obj = expr.expression.expression
    const fn = expr.expression.name.text
    if (ts.isIdentifier(obj) && obj.text === "Math") {
      const args = expr.arguments.map((a) => evalExprExact(a, env, state, action, stateParam, actionParam))
      if (fn === "max") return Math.max(args[0]!, args[1]!)
      if (fn === "min") return Math.min(args[0]!, args[1]!)
      if (fn === "abs") return Math.abs(args[0]!)
    }
    throw new Error(`Unsupported call expression: ${expr.getText()}`)
  }
  if (ts.isBinaryExpression(expr)) {
    const l = evalExprExact(expr.left, env, state, action, stateParam, actionParam)
    const r = evalExprExact(expr.right, env, state, action, stateParam, actionParam)
    switch (expr.operatorToken.kind) {
      case ts.SyntaxKind.PlusToken:
        return l + r
      case ts.SyntaxKind.MinusToken:
        return l - r
      case ts.SyntaxKind.AsteriskToken:
        return l * r
      case ts.SyntaxKind.SlashToken:
        return r === 0 ? 0 : l / r
      case ts.SyntaxKind.GreaterThanToken:
        return l > r ? 1 : 0
      case ts.SyntaxKind.GreaterThanEqualsToken:
        return l >= r ? 1 : 0
      case ts.SyntaxKind.LessThanToken:
        return l < r ? 1 : 0
      case ts.SyntaxKind.LessThanEqualsToken:
        return l <= r ? 1 : 0
      case ts.SyntaxKind.EqualsEqualsEqualsToken:
      case ts.SyntaxKind.EqualsEqualsToken:
        return Math.abs(l - r) < 1e-9 ? 1 : 0
      case ts.SyntaxKind.ExclamationEqualsEqualsToken:
      case ts.SyntaxKind.ExclamationEqualsToken:
        return Math.abs(l - r) >= 1e-9 ? 1 : 0
      case ts.SyntaxKind.AmpersandAmpersandToken:
        return l > 0.5 && r > 0.5 ? 1 : 0
      case ts.SyntaxKind.BarBarToken:
        return l > 0.5 || r > 0.5 ? 1 : 0
      default:
        throw new Error(`Unsupported binary operator: ${ts.SyntaxKind[expr.operatorToken.kind]}`)
    }
  }
  throw new Error(`Unsupported expression kind: ${ts.SyntaxKind[expr.kind]}`)
}

const evalExprSmooth = (
  expr: ts.Expression,
  tape: AutogradTape,
  env: Record<string, TapeNode>,
  state: Record<string, TapeNode>,
  action: Record<string, TapeNode>,
  stateParam: string,
  actionParam: string,
  tau: number
): TapeNode => {
  if (ts.isParenthesizedExpression(expr)) {
    return evalExprSmooth(expr.expression, tape, env, state, action, stateParam, actionParam, tau)
  }
  if (ts.isNumericLiteral(expr)) return tape.leaf(Number(expr.text))
  if (expr.kind === ts.SyntaxKind.TrueKeyword) return tape.leaf(1)
  if (expr.kind === ts.SyntaxKind.FalseKeyword) return tape.leaf(0)
  if (ts.isIdentifier(expr)) {
    const name = expr.text
    if (name in env) return env[name]!
    throw new Error(`Unknown identifier in reducer: ${name}`)
  }
  if (ts.isPropertyAccessExpression(expr) && ts.isIdentifier(expr.expression)) {
    const root = expr.expression.text
    const prop = expr.name.text
    if (root === stateParam) return state[prop] ?? tape.leaf(0)
    if (root === actionParam) return action[prop] ?? tape.leaf(0)
    throw new Error(`Unsupported property access: ${root}.${prop}`)
  }
  if (ts.isPrefixUnaryExpression(expr)) {
    const v = evalExprSmooth(expr.operand, tape, env, state, action, stateParam, actionParam, tau)
    if (expr.operator === ts.SyntaxKind.MinusToken) return tape.scale(v, -1)
    if (expr.operator === ts.SyntaxKind.PlusToken) return v
    if (expr.operator === ts.SyntaxKind.ExclamationToken) return tape.addConst(tape.scale(v, -1), 1)
    throw new Error(`Unsupported unary operator: ${ts.SyntaxKind[expr.operator]}`)
  }
  if (ts.isConditionalExpression(expr)) {
    const g = evalExprSmooth(expr.condition, tape, env, state, action, stateParam, actionParam, tau)
    const a = evalExprSmooth(expr.whenTrue, tape, env, state, action, stateParam, actionParam, tau)
    const b = evalExprSmooth(expr.whenFalse, tape, env, state, action, stateParam, actionParam, tau)
    return smoothMux(tape, g, a, b)
  }
  if (ts.isCallExpression(expr) && ts.isPropertyAccessExpression(expr.expression)) {
    const obj = expr.expression.expression
    const fn = expr.expression.name.text
    if (ts.isIdentifier(obj) && obj.text === "Math") {
      const args = expr.arguments.map((a) => evalExprSmooth(a, tape, env, state, action, stateParam, actionParam, tau))
      if (fn === "max") return smoothMax(tape, args[0]!, args[1]!, tau)
      if (fn === "min") return smoothMin(tape, args[0]!, args[1]!, tau)
      if (fn === "abs") return smoothAbs(tape, args[0]!, tau)
    }
    throw new Error(`Unsupported call expression: ${expr.getText()}`)
  }
  if (ts.isBinaryExpression(expr)) {
    const l = evalExprSmooth(expr.left, tape, env, state, action, stateParam, actionParam, tau)
    const r = evalExprSmooth(expr.right, tape, env, state, action, stateParam, actionParam, tau)
    switch (expr.operatorToken.kind) {
      case ts.SyntaxKind.PlusToken:
        return tape.add(l, r)
      case ts.SyntaxKind.MinusToken:
        return tape.sub(l, r)
      case ts.SyntaxKind.AsteriskToken:
        return tape.mul(l, r)
      case ts.SyntaxKind.SlashToken:
        return smoothDiv(tape, l, r)
      case ts.SyntaxKind.GreaterThanToken:
        return tape.softStep(tape.sub(l, r), 0, tau)
      case ts.SyntaxKind.GreaterThanEqualsToken:
        return tape.softStep(tape.sub(l, r), -0.05 * tau, tau)
      case ts.SyntaxKind.LessThanToken:
        return tape.softStep(tape.sub(r, l), 0, tau)
      case ts.SyntaxKind.LessThanEqualsToken:
        return tape.softStep(tape.sub(r, l), -0.05 * tau, tau)
      case ts.SyntaxKind.EqualsEqualsEqualsToken:
      case ts.SyntaxKind.EqualsEqualsToken:
        return smoothEq(tape, l, r, tau)
      case ts.SyntaxKind.ExclamationEqualsEqualsToken:
      case ts.SyntaxKind.ExclamationEqualsToken:
        return tape.addConst(tape.scale(smoothEq(tape, l, r, tau), -1), 1)
      case ts.SyntaxKind.AmpersandAmpersandToken:
        return tape.mul(l, r)
      case ts.SyntaxKind.BarBarToken:
        return tape.sub(tape.add(l, r), tape.mul(l, r))
      default:
        throw new Error(`Unsupported binary operator: ${ts.SyntaxKind[expr.operatorToken.kind]}`)
    }
  }
  throw new Error(`Unsupported expression kind: ${ts.SyntaxKind[expr.kind]}`)
}

const execStmtExact = (
  stmt: ts.Statement,
  env: Record<string, number>,
  state: Record<string, number>,
  action: Record<string, number>,
  stateParam: string,
  actionParam: string
): Record<string, number> | null => {
  if (ts.isBlock(stmt)) {
    for (const s of stmt.statements) {
      const ret = execStmtExact(s, env, state, action, stateParam, actionParam)
      if (ret) return ret
    }
    return null
  }
  if (ts.isVariableStatement(stmt)) {
    for (const decl of stmt.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && decl.initializer) {
        env[decl.name.text] = evalExprExact(decl.initializer, env, state, action, stateParam, actionParam)
      }
    }
    return null
  }
  if (ts.isExpressionStatement(stmt) && ts.isBinaryExpression(stmt.expression) && ts.isIdentifier(stmt.expression.left)) {
    const name = stmt.expression.left.text
    const rhs = evalExprExact(stmt.expression.right, env, state, action, stateParam, actionParam)
    const op = stmt.expression.operatorToken.kind
    if (op === ts.SyntaxKind.EqualsToken) env[name] = rhs
    else if (op === ts.SyntaxKind.PlusEqualsToken) env[name] = (env[name] ?? 0) + rhs
    else if (op === ts.SyntaxKind.MinusEqualsToken) env[name] = (env[name] ?? 0) - rhs
    else if (op === ts.SyntaxKind.AsteriskEqualsToken) env[name] = (env[name] ?? 0) * rhs
    return null
  }
  if (ts.isIfStatement(stmt)) {
    const c = evalExprExact(stmt.expression, env, state, action, stateParam, actionParam)
    if (c > 0.5) return execStmtExact(stmt.thenStatement, env, state, action, stateParam, actionParam)
    if (stmt.elseStatement) return execStmtExact(stmt.elseStatement, env, state, action, stateParam, actionParam)
    return null
  }
  if (ts.isReturnStatement(stmt) && stmt.expression && ts.isObjectLiteralExpression(stmt.expression)) {
    const out: Record<string, number> = {}
    for (const prop of stmt.expression.properties) {
      if (ts.isShorthandPropertyAssignment(prop)) {
        out[prop.name.text] = env[prop.name.text] ?? 0
      } else if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name)) {
        out[prop.name.text] = evalExprExact(prop.initializer, env, state, action, stateParam, actionParam)
      }
    }
    return out
  }
  return null
}

const execStmtSmooth = (
  stmt: ts.Statement,
  tape: AutogradTape,
  env: Record<string, TapeNode>,
  state: Record<string, TapeNode>,
  action: Record<string, TapeNode>,
  stateParam: string,
  actionParam: string,
  tau: number
): Record<string, TapeNode> | null => {
  if (ts.isBlock(stmt)) {
    for (const s of stmt.statements) {
      const ret = execStmtSmooth(s, tape, env, state, action, stateParam, actionParam, tau)
      if (ret) return ret
    }
    return null
  }
  if (ts.isVariableStatement(stmt)) {
    for (const decl of stmt.declarationList.declarations) {
      if (ts.isIdentifier(decl.name) && decl.initializer) {
        env[decl.name.text] = evalExprSmooth(decl.initializer, tape, env, state, action, stateParam, actionParam, tau)
      }
    }
    return null
  }
  if (ts.isExpressionStatement(stmt) && ts.isBinaryExpression(stmt.expression) && ts.isIdentifier(stmt.expression.left)) {
    const name = stmt.expression.left.text
    const rhs = evalExprSmooth(stmt.expression.right, tape, env, state, action, stateParam, actionParam, tau)
    const op = stmt.expression.operatorToken.kind
    if (op === ts.SyntaxKind.EqualsToken) env[name] = rhs
    else if (op === ts.SyntaxKind.PlusEqualsToken) env[name] = tape.add(env[name] ?? tape.leaf(0), rhs)
    else if (op === ts.SyntaxKind.MinusEqualsToken) env[name] = tape.sub(env[name] ?? tape.leaf(0), rhs)
    else if (op === ts.SyntaxKind.AsteriskEqualsToken) env[name] = tape.mul(env[name] ?? tape.leaf(0), rhs)
    return null
  }
  if (ts.isIfStatement(stmt)) {
    const gate = evalExprSmooth(stmt.expression, tape, env, state, action, stateParam, actionParam, tau)
    const thenEnv: Record<string, TapeNode> = { ...env }
    const elseEnv: Record<string, TapeNode> = { ...env }
    execStmtSmooth(stmt.thenStatement, tape, thenEnv, state, action, stateParam, actionParam, tau)
    if (stmt.elseStatement) {
      execStmtSmooth(stmt.elseStatement, tape, elseEnv, state, action, stateParam, actionParam, tau)
    }
    const keys = new Set([...Object.keys(thenEnv), ...Object.keys(elseEnv)])
    for (const k of keys) {
      const a = thenEnv[k]
      const b = elseEnv[k]
      if (a && b && a !== b) {
        env[k] = smoothMux(tape, gate, a, b)
      } else if (a && !b) {
        env[k] = smoothMux(tape, gate, a, tape.leaf(0))
      } else if (b && !a) {
        env[k] = smoothMux(tape, gate, tape.leaf(0), b)
      }
    }
    return null
  }
  if (ts.isReturnStatement(stmt) && stmt.expression && ts.isObjectLiteralExpression(stmt.expression)) {
    const out: Record<string, TapeNode> = {}
    for (const prop of stmt.expression.properties) {
      if (ts.isShorthandPropertyAssignment(prop)) {
        out[prop.name.text] = env[prop.name.text] ?? tape.leaf(0)
      } else if (ts.isPropertyAssignment(prop) && ts.isIdentifier(prop.name)) {
        out[prop.name.text] = evalExprSmooth(prop.initializer, tape, env, state, action, stateParam, actionParam, tau)
      }
    }
    return out
  }
  return null
}

const parseExpr = (exprSource: string): ts.Expression => {
  const sf = ts.createSourceFile("expr.ts", `(${exprSource})`, ts.ScriptTarget.Latest, true)
  const first = sf.statements[0]
  if (!first || !ts.isExpressionStatement(first)) throw new Error(`Invalid expression: ${exprSource}`)
  return first.expression
}

const buildInvariantMarginSmooth = (
  expr: ts.Expression,
  tape: AutogradTape,
  state: Record<string, TapeNode>,
  tau: number
): TapeNode => {
  const unwrapped = ts.isParenthesizedExpression(expr) ? expr.expression : expr
  if (ts.isBinaryExpression(unwrapped)) {
    const l = evalExprSmooth(unwrapped.left, tape, {}, state, {}, "state", "action", tau)
    const r = evalExprSmooth(unwrapped.right, tape, {}, state, {}, "state", "action", tau)
    switch (unwrapped.operatorToken.kind) {
      case ts.SyntaxKind.GreaterThanEqualsToken:
      case ts.SyntaxKind.GreaterThanToken:
        return tape.sub(l, r)
      case ts.SyntaxKind.LessThanEqualsToken:
      case ts.SyntaxKind.LessThanToken:
        return tape.sub(r, l)
      case ts.SyntaxKind.EqualsEqualsEqualsToken:
      case ts.SyntaxKind.EqualsEqualsToken:
        return tape.scale(smoothAbs(tape, tape.sub(l, r), tau), -1)
    }
  }
  const okProb = evalExprSmooth(unwrapped, tape, {}, state, {}, "state", "action", tau)
  return tape.addConst(okProb, -0.5)
}

export const compileReducerToCircuit = (source: string): CompiledReducer => {
  const sf = ts.createSourceFile("reducer.ts", source, ts.ScriptTarget.Latest, true)
  const { body, stateParam, actionParam } = findReducerBody(sf)

  const stateKeys = new Set<string>()
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === stateParam) {
      stateKeys.add(node.name.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(body)

  const jsCode = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None }
  }).outputText
  const fnNameMatch = source.match(/function\s+([A-Za-z0-9_$]+)/) || source.match(/const\s+([A-Za-z0-9_$]+)\s*=/)
  const fnName = fnNameMatch?.[1] ?? "step"
  const evalNative = new Function(`${jsCode}; return ${fnName};`)() as (
    state: Record<string, number>,
    action: Record<string, number>
  ) => Record<string, number>

  const evalExact = (state: Record<string, number>, action: Record<string, number>): Record<string, number> => {
    const env: Record<string, number> = {}
    const out = execStmtExact(body, env, state, action, stateParam, actionParam)
    return out ?? { ...state }
  }

  const evalSmooth = (
    tape: AutogradTape,
    state: Record<string, TapeNode>,
    action: Record<string, TapeNode>,
    tau: number
  ): Record<string, TapeNode> => {
    const env: Record<string, TapeNode> = {}
    const out = execStmtSmooth(body, tape, env, state, action, stateParam, actionParam, tau)
    return out ?? { ...state }
  }

  return {
    stateKeys: [...stateKeys],
    evalExact,
    evalSmooth,
    evalNative
  }
}

export const falsifyReducer = (options: FalsifyReducerOptions): FalsifyReducerResult => {
  const started = performance.now()
  const compiled = compileReducerToCircuit(options.source)
  const invAst = parseExpr(options.invariantExpr)
  const maxIter = options.steps ?? 140
  const maxRestarts = options.restarts ?? 4
  const lr = options.lr ?? 0.35
  const A = options.actionFields.length
  const totalParams = options.horizon * A

  let rng = (options.seed ?? 101) >>> 0
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0
    return (rng / 0xffffffff - 0.5) * 1.4
  }

  let totalEvals = 0

  const decodeDiscreteAction = (logits: Float64Array, t: number): Record<string, number> => {
    const act: Record<string, number> = {}
    for (let j = 0; j < A; j++) {
      const f = options.actionFields[j]!
      const raw = logits[t * A + j]!
      const sig = 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, raw))))
      if (f.kind === "bool") {
        act[f.name] = raw >= 0 ? 1 : 0
      } else if (f.kind === "range") {
        const lo = f.min ?? 0
        const hi = f.max ?? 1
        act[f.name] = Math.round((lo + sig * (hi - lo)) * 100) / 100
      } else {
        act[f.name] = Math.round(sig * 100) / 100
      }
    }
    return act
  }

  for (let restart = 1; restart <= maxRestarts; restart++) {
    const logits = new Float64Array(totalParams)
    const m = new Float64Array(totalParams)
    const v = new Float64Array(totalParams)
    for (let i = 0; i < totalParams; i++) logits[i] = nextRand()

    for (let iter = 1; iter <= maxIter; iter++) {
      totalEvals++
      const progress = iter / maxIter
      const tau = Math.max(0.14, 1.8 * (1 - progress) + 0.14)

      const tape = new AutogradTape()
      let sNodes: Record<string, TapeNode> = {}
      for (const [k, val] of Object.entries(options.initialState)) {
        sNodes[k] = tape.leaf(val)
      }

      const logitNodes: TapeNode[] = []
      let minMargin: TapeNode | null = null

      for (let t = 0; t < options.horizon; t++) {
        const actNodes: Record<string, TapeNode> = {}
        for (let j = 0; j < A; j++) {
          const f = options.actionFields[j]!
          const lNode = tape.leaf(logits[t * A + j]!)
          logitNodes.push(lNode)
          const sig = tape.sigmoid(lNode)
          if (f.kind === "range") {
            const lo = f.min ?? 0
            const hi = f.max ?? 1
            actNodes[f.name] = tape.addConst(tape.scale(sig, hi - lo), lo)
          } else {
            actNodes[f.name] = sig
          }
        }
        sNodes = compiled.evalSmooth(tape, sNodes, actNodes, tau)
        const margin = buildInvariantMarginSmooth(invAst, tape, sNodes, tau)
        if (!minMargin || margin.val < minMargin.val) {
          minMargin = margin
        }
      }

      const loss = tape.softplus(minMargin!, 2)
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

      let curExact = { ...options.initialState }
      let curNative = { ...options.initialState }
      const trace: Record<string, number>[] = []
      for (let t = 0; t < options.horizon; t++) {
        const act = decodeDiscreteAction(logits, t)
        trace.push(act)
        curExact = compiled.evalExact(curExact, act)
        curNative = compiled.evalNative(curNative, act)
        const exactOk = evalExprExact(invAst, {}, curExact, {}, "state", "action") > 0.5
        const nativeOk = evalExprExact(invAst, {}, curNative, {}, "state", "action") > 0.5
        if (!exactOk && !nativeOk) {
          return {
            found: true,
            verifiedNative: true,
            durationMs: Math.round(performance.now() - started),
            evaluations: totalEvals,
            restartsUsed: restart,
            trace,
            finalState: curNative
          }
        }
      }
    }
  }

  return {
    found: false,
    verifiedNative: false,
    durationMs: Math.round(performance.now() - started),
    evaluations: totalEvals,
    restartsUsed: maxRestarts
  }
}
