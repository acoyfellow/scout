---
name: scout
description: Run pluggable browser bug, leak, performance, and formal-spec sweeps against live URLs or PR previews, fix findings, and verify fixes in ~2s.
---

# Scout Agent Workflow

Use Scout whenever you edit UI/frontend code, review a PR preview, investigate a slow page, or verify a state machine.

## 1. Sweep the live URL (1 browser boot)

```bash
npx @acoyfellow/scout sweep <url> --inject --agent
```

Add `--pack deep` to include `perf:frames`, `perf:inp`, `mem:leaks` (true-idle DOM culprit + 3x post-GC leak check), and `chaos:stream`.
Add `--spock <file.spock> --spock-map <map.mjs>` to verify live runtime transitions against a Spock model.

## 2. Read ranked findings & fix the highest impactScore first

Each finding gives:
- `id` (e.g. `f_ea213231`), saved to `.scout/findings/<id>.json`
- `where`: exact bundle, selector + attribute, or spec action
- `why`: measured evidence
- `fix`: concrete remediation hint
- `check`: exact verify command

## 3. Surgically verify each fix (~2s)

```bash
npx @acoyfellow/scout verify f_ea213231
```

Exit `0` = `FIXED`. Exit `1` = `STILL_FAILING`. Exit `2` = `AUTH_REDIRECT` / transport error.

## 4. Authenticated previews

Never pass tokens in CLI argv. Use env vars or attach to an existing logged-in tab:
- `SCOUT_CF_ACCESS_TOKEN=... npx @acoyfellow/scout sweep <url> --inject --agent`
- `npx @acoyfellow/scout sweep <url> --cmux <surface:N> --inject --agent`
- `npx @acoyfellow/scout sweep <url> --cdp http://127.0.0.1:9222 --inject --agent`

## 5. MCP server mode

```json
{
  "mcpServers": {
    "scout": {
      "command": "npx",
      "args": ["-y", "@acoyfellow/scout", "mcp"]
    }
  }
}
```
