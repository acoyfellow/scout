# scout

Pluggable browser bug, leak, performance, formal-spec (`spock` / TLA+), and static-rule (`semguard`) verification engine built for coding agents.

- Live demo: https://scout.customer0.dev/
- Agent skill: https://scout.customer0.dev/SKILL.md
- Machine-readable docs: https://scout.customer0.dev/llms.txt
- Docs: https://scout.customer0.dev/docs

## Quickstart

```bash
# Sweep any URL in one browser boot -> ranked report + receipts in .scout/findings/*.json
npx github:acoyfellow/scout sweep https://scout.customer0.dev/ --inject --agent

# Surgical ~2s re-check on a single finding after editing code
npx github:acoyfellow/scout verify f_ea213231

# Deep pass: adds 60fps scroll jank, click-to-paint INP, idle DOM culprit & offline chaos
npx github:acoyfellow/scout sweep https://scout.customer0.dev/ --inject --pack deep --agent

# Three-plane pass: browser layers + Spock formal trace + Semguard static rules
npx github:acoyfellow/scout sweep https://scout.customer0.dev/ --spock checkout.spock --spock-map map.mjs --semguard . --agent
```

## Connect via MCP (stdio JSON-RPC 2.0)

```json
{
  "mcpServers": {
    "scout": {
      "command": "npx",
      "args": ["-y", "github:acoyfellow/scout", "mcp"]
    }
  }
}
```

Tools exposed: `scout_sweep`, `scout_verify`, `scout_bench`, `scout_hunt`.

## Built-in Layers (10)

| Layer | Pack | Signal |
|---|---|---|
| `cdp:coverage` | `fast`, `perf`, `deep` | V8 unused JS/CSS per bundle (stable across content hashes) |
| `net:hygiene` | `fast`, `perf`, `deep` | Missing compression, duplicate fetches, cache headers, cold-boot iframes |
| `ui:matrix` | `fast`, `bugs`, `deep` | Desktop + mobile overflow, keyboard Tab traps, menu layout shifts, console/page errors |
| `sec:hygiene` | `fast`, `bugs`, `deep` | Deprecated CSP directives, missing security headers, unsafe links, leaked storage secrets |
| `spec:spock` | `fast`, `bugs`, `deep` | Local `spock check` + live JSONL `spock trace` verification |
| `static:semguard` | `fast`, `bugs`, `deep` | Local `semguard check --format json` static guardrails |
| `perf:frames` | `perf`, `deep` | 60fps `rAF` scroll pacing (`p50`/`p95`/`max`, dropped `<30fps` frames) |
| `perf:inp` | `perf`, `deep` | Real click/type-to-double-rAF paint latency |
| `mem:leaks` | `bugs`, `deep` | Pre-click true-idle DOM mutation storm with element+attribute culprit + 3x post-GC leak check |
| `chaos:stream` | `bugs`, `deep` | Offline/reconnect recovery |

Drop custom repo layers into `.scout/layers/*.mjs` to extend `scout sweep`.

## Authenticated Previews

```bash
SCOUT_CF_ACCESS_TOKEN="$(cloudflared access token --app https://pr-42.example.com)" \
  npx github:acoyfellow/scout sweep https://pr-42.example.com --inject --agent

npx github:acoyfellow/scout sweep https://pr-42.example.com --cdp http://127.0.0.1:9222 --inject
npx github:acoyfellow/scout sweep https://pr-42.example.com --storage-state auth.json --inject
```

## License

MIT
