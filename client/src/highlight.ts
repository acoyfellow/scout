export type CodeToken = {
  readonly cls: string | null
  readonly text: string
}

export type MarkdownLine =
  | { readonly kind: "h2"; readonly text: string }
  | { readonly kind: "h3"; readonly text: string }
  | { readonly kind: "blank" }
  | { readonly kind: "inline"; readonly parts: readonly CodeToken[] }

const TS_KEYWORDS = new Set([
  "import",
  "from",
  "export",
  "const",
  "let",
  "var",
  "return",
  "async",
  "await",
  "function",
  "type",
  "interface",
  "if",
  "else",
  "true",
  "false",
  "null",
  "undefined",
  "new"
])

const TS_TOKEN_RE =
  /(`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_$][A-Za-z0-9_$]*\b|===|!==|=>|[{}()[\].,:;?+-])/g

export const tokenizeTs = (code: string): readonly CodeToken[] => {
  const out: CodeToken[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null
  TS_TOKEN_RE.lastIndex = 0

  while ((match = TS_TOKEN_RE.exec(code)) !== null) {
    if (match.index > lastIndex) {
      out.push({ cls: null, text: code.slice(lastIndex, match.index) })
    }
    const token = match[0]
    const nextChar = code[match.index + token.length] ?? ""
    let cls = "text-[#faf7f2]"

    if (token.startsWith('"') || token.startsWith("'") || token.startsWith("`")) {
      cls = "text-[#86efac]"
    } else if (/^\d/.test(token)) {
      cls = "text-[#fcd34d]"
    } else if (TS_KEYWORDS.has(token)) {
      cls = "text-[#fb923c] font-medium"
    } else if (nextChar === "(" && /^[A-Za-z_$]/.test(token)) {
      cls = "text-[#93c5fd]"
    } else if (nextChar === ":" && /^[A-Za-z_$]/.test(token)) {
      cls = "text-[#fdba74]"
    } else if (/^[{}()[\].,:;?+-]|===|!==|=>$/.test(token)) {
      cls = "text-[#a8a29e]"
    }

    out.push({ cls, text: token })
    lastIndex = match.index + token.length
  }

  if (lastIndex < code.length) {
    out.push({ cls: null, text: code.slice(lastIndex) })
  }
  return out
}

const JSON_TOKEN_RE =
  /("(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?|[{}[\],:])/g

export const tokenizeJson = (json: string): readonly CodeToken[] => {
  const out: CodeToken[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null
  JSON_TOKEN_RE.lastIndex = 0

  while ((match = JSON_TOKEN_RE.exec(json)) !== null) {
    if (match.index > lastIndex) {
      out.push({ cls: null, text: json.slice(lastIndex, match.index) })
    }
    const token = match[0]
    const after = json.slice(match.index + token.length)
    const isKey = token.startsWith('"') && /^\s*:/.test(after)
    let cls = "text-[#faf7f2]"

    if (isKey) {
      cls = "text-[#fdba74]"
    } else if (token === '"[REDACTED]"') {
      cls = "rounded bg-[#ea580c]/25 px-1 text-[#fbbf24] font-semibold"
    } else if (token.startsWith('"')) {
      cls = "text-[#86efac]"
    } else if (token === "false") {
      cls = "text-[#f87171] font-semibold"
    } else if (token === "true") {
      cls = "text-[#4ade80] font-semibold"
    } else if (token === "null") {
      cls = "text-[#c084fc]"
    } else if (/^-?\d/.test(token)) {
      cls = "text-[#93c5fd]"
    } else {
      cls = "text-[#8a7f74]"
    }

    out.push({ cls, text: token })
    lastIndex = match.index + token.length
  }

  if (lastIndex < json.length) {
    out.push({ cls: null, text: json.slice(lastIndex) })
  }
  return out
}

const MD_INLINE_RE = /(\*\*[^*]+\*\*|`[^`]+`)/g

export const tokenizeMarkdown = (md: string): readonly MarkdownLine[] =>
  md.split("\n").map((line) => {
    if (line.startsWith("## ")) return { kind: "h2", text: line }
    if (line.startsWith("### ")) return { kind: "h3", text: line }
    if (line.trim() === "") return { kind: "blank" }
    const parts: CodeToken[] = []
    let last = 0
    let m: RegExpExecArray | null
    MD_INLINE_RE.lastIndex = 0
    while ((m = MD_INLINE_RE.exec(line)) !== null) {
      if (m.index > last) parts.push({ cls: null, text: line.slice(last, m.index) })
      const tok = m[0]
      if (tok.startsWith("**")) {
        parts.push({ cls: "font-semibold text-[#b91c1c]", text: tok.slice(2, -2) })
      } else {
        parts.push({ cls: "rounded bg-[#f3ede3] px-1 py-0.5 text-[#9a3412]", text: tok.slice(1, -1) })
      }
      last = m.index + tok.length
    }
    if (last < line.length) parts.push({ cls: null, text: line.slice(last) })
    return { kind: "inline", parts }
  })

const TLA_KEYWORDS = new Set([
  "MODULE",
  "EXTENDS",
  "CONSTANTS",
  "VARIABLES",
  "IF",
  "THEN",
  "ELSE",
  "UNCHANGED",
  "BOOLEAN",
  "TRUE",
  "FALSE",
  "SPECIFICATION",
  "INVARIANTS",
  "CHECK_DEADLOCK"
])

const TLA_TOKEN_RE =
  /("(?:\\.|[^"\\])*"|\\(?:in|E|A)\b|\/\\|\\\/|==|<<|>>|\b\d+\b|\b[A-Za-z_][A-Za-z0-9_]*'?)/g

export const tokenizeTla = (source: string): readonly CodeToken[] => {
  const out: CodeToken[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null
  TLA_TOKEN_RE.lastIndex = 0

  while ((match = TLA_TOKEN_RE.exec(source)) !== null) {
    if (match.index > lastIndex) {
      out.push({ cls: null, text: source.slice(lastIndex, match.index) })
    }
    const token = match[0]
    let cls = "text-[#faf7f2]"

    if (token.startsWith('"')) {
      cls = "text-[#86efac]"
    } else if (/^\d+$/.test(token)) {
      cls = "text-[#93c5fd]"
    } else if (TLA_KEYWORDS.has(token)) {
      cls = "text-[#fb923c] font-semibold"
    } else if (/^(\\[inEA]|\/\\|\\\/|==|<<|>>)$/.test(token)) {
      cls = "text-[#c084fc]"
    } else if (token.endsWith("'")) {
      cls = "text-[#fcd34d]"
    } else if (/^[A-Z][A-Za-z0-9_]*$/.test(token)) {
      cls = "text-[#fdba74]"
    }

    out.push({ cls, text: token })
    lastIndex = match.index + token.length
  }

  if (lastIndex < source.length) {
    out.push({ cls: null, text: source.slice(lastIndex) })
  }
  return out
}
