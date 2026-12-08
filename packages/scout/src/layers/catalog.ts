export interface LayerCatalogEntry {
  readonly id: string
  readonly plane: "Runtime" | "Frontier" | "Formal" | "Static" | "Mutation"
  readonly packs: readonly string[]
  readonly summary: string
}

export const LAYER_CATALOG: readonly LayerCatalogEntry[] = [
  {
    id: "cdp:coverage",
    plane: "Runtime",
    packs: ["fast", "perf", "deep"],
    summary: "V8 byte-level unused JS/CSS per bundle (hash-normalized across rebuilds)."
  },
  {
    id: "net:hygiene",
    plane: "Runtime",
    packs: ["fast", "perf", "deep"],
    summary: "Missing compression, duplicate fetches, cache headers, and cold-boot iframes."
  },
  {
    id: "ui:matrix",
    plane: "Runtime",
    packs: ["fast", "bugs", "a11y", "deep"],
    summary: "Desktop + mobile (390x844) overflow, Tab focus traps, menu shifts, and console/page errors."
  },
  {
    id: "a11y:wcag",
    plane: "Runtime",
    packs: ["fast", "bugs", "a11y", "deep"],
    summary: "WCAG 2.2 AA: alt, names, labels, landmarks, headings, dup IDs, 24px targets, and contrast."
  },
  {
    id: "sec:hygiene",
    plane: "Runtime",
    packs: ["fast", "bugs", "deep"],
    summary: "Deprecated CSP directives, mixed HTTP content, javascript: links, and leaked secrets."
  },
  {
    id: "sec:taint",
    plane: "Runtime",
    packs: ["agent", "bugs", "deep"],
    summary: "Canary taint into innerHTML/insertAdjacentHTML XSS sinks and hidden agent prompt-injection channels."
  },
  {
    id: "agent:webmcp",
    plane: "Runtime",
    packs: ["agent", "bugs", "deep"],
    summary: "WebMCP tool-poisoning rug-pulls, unconfirmed destructive tools, and form-vs-schema drift."
  },
  {
    id: "perf:frames",
    plane: "Runtime",
    packs: ["perf", "deep"],
    summary: "60fps requestAnimationFrame scroll pacing (p50/p95/max and dropped <30fps frames)."
  },
  {
    id: "perf:inp",
    plane: "Runtime",
    packs: ["perf", "deep"],
    summary: "Real click/type-to-double-rAF paint latency on visible controls."
  },
  {
    id: "perf:boot",
    plane: "Runtime",
    packs: ["perf", "deep"],
    summary: "Cold-boot script parse/eval waterfall flagging eager main-thread stalls (>80ms)."
  },
  {
    id: "perf:renders",
    plane: "Runtime",
    packs: ["perf", "deep"],
    summary: "Active input commit-storm and wasted React/DOM fan-out attribution per keystroke."
  },
  {
    id: "perf:trace",
    plane: "Runtime",
    packs: ["perf", "deep"],
    summary: "Long-Animation-Frame forced synchronous reflow and script/package blame attribution."
  },
  {
    id: "perf:wire",
    plane: "Runtime",
    packs: ["perf", "deep"],
    summary: "Bidirectional WebSocket, SSE, and POST RX/TX chatter-storm and oversized-frame wire budgets."
  },
  {
    id: "mem:leaks",
    plane: "Runtime",
    packs: ["bugs", "deep"],
    summary: "True-idle DOM mutation storm culprit and 3-cycle post-GC DOM/listener/heap leak check."
  },
  {
    id: "chaos:stream",
    plane: "Runtime",
    packs: ["chaos", "bugs", "deep"],
    summary: "Offline/reconnect network fault recovery check."
  },
  {
    id: "chaos:race",
    plane: "Runtime",
    packs: ["chaos", "bugs", "deep"],
    summary: "CDP Fetch double-submit, out-of-order stale response overwrite, and HTTP 500 stuck spinner check."
  },
  {
    id: "state:roundtrip",
    plane: "Frontier",
    packs: ["frontier", "bugs", "deep"],
    summary: "F5 reload state drift, History Back/popstate SPA desync, bfcache dead/stuck forms, and no-store audit."
  },
  {
    id: "dst:clock",
    plane: "Frontier",
    packs: ["frontier", "deep"],
    summary: "Deterministic virtual-clock DST rollover and timer drift check."
  },
  {
    id: "sync:tabs",
    plane: "Frontier",
    packs: ["frontier", "deep"],
    summary: "Multi-tab BroadcastChannel/storage/logout convergence and deadlock check."
  },
  {
    id: "meta:symmetry",
    plane: "Frontier",
    packs: ["frontier", "deep"],
    summary: "Metamorphic open/close, filter toggle, and undo/redo state-symmetry invariants."
  },
  {
    id: "spec:spock",
    plane: "Formal",
    packs: ["fast", "bugs", "deep"],
    summary: "Native spock check + live JSONL spock trace verification (~130ms)."
  },
  {
    id: "static:semguard",
    plane: "Static",
    packs: ["fast", "bugs", "deep"],
    summary: "Built-in anti-jank static UI rules (no-unscoped-has, no-raw-resize-observer) plus native Semguard AST/Datalog rules."
  },
  {
    id: "mutate:diff",
    plane: "Mutation",
    packs: ["mutate", "bugs", "deep"],
    summary: "Native @mutant --line-range on git-diff hunks + cache + ~300ms single-mutant verify."
  }
]

export const BUILTIN_LAYER_COUNT = LAYER_CATALOG.length
