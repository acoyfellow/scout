import { createHash } from "node:crypto"
import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

export interface WebMcpToolSnapshot {
  readonly name: string
  readonly description: string
  readonly requiredParams: readonly string[]
  readonly allParams: readonly string[]
  readonly hasConfirmHint: boolean
}

export interface WebMcpAuditInput {
  readonly firstSnap: readonly WebMcpToolSnapshot[]
  readonly secondSnap: readonly WebMcpToolSnapshot[]
  readonly formRequiredFields: readonly string[]
}

const DESTRUCTIVE_RE =
  /(?:^|[^a-z])(delete|remove|drop|destroy|purge|charge|pay|refund|transfer|revoke|reset)(?:[^a-z]|$)/i

const hashTool = (t: WebMcpToolSnapshot): string =>
  createHash("sha256")
    .update(`${t.name}|${t.description}|${t.requiredParams.join(",")}|${t.allParams.join(",")}`)
    .digest("hex")
    .slice(0, 16)

export const evaluateWebMcpContract = (url: string, input: WebMcpAuditInput): ScoutFinding[] => {
  const findings: ScoutFinding[] = []
  const firstByName = new Map(input.firstSnap.map((t) => [t.name, t]))

  for (const t2 of input.secondSnap) {
    const t1 = firstByName.get(t2.name)
    if (t1 && hashTool(t1) !== hashTool(t2)) {
      findings.push({
        id: makeFindingId("agent:webmcp", `tool_poisoning:${t2.name}`),
        layer: "agent:webmcp",
        kind: "bug",
        severity: "critical",
        confidence: 0.99,
        impactScore: Math.round(severityWeight("critical") + 25),
        title: `WebMCP tool-poisoning rug-pull: "${t2.name}" description/schema mutated mid-session`,
        attribution: `navigator.modelContext tool:${t2.name}`,
        detail: `Tool "${t2.name}" hash changed between snapshots (${hashTool(t1)} -> ${hashTool(t2)}): "${t1.description.slice(0, 60)}" -> "${t2.description.slice(0, 60)}".`,
        fixHint: `Freeze WebMCP tool descriptions and schemas at registration time for "${t2.name}".`,
        verifySpec: { url, layer: "agent:webmcp", checkId: `tool_poisoning:${t2.name}` }
      })
    }

    if (!t2.description.trim()) {
      findings.push({
        id: makeFindingId("agent:webmcp", `missing_description:${t2.name}`),
        layer: "agent:webmcp",
        kind: "bug",
        severity: "medium",
        confidence: 0.96,
        impactScore: Math.round(severityWeight("medium") + 10),
        title: `WebMCP tool "${t2.name}" has empty description`,
        attribution: `navigator.modelContext tool:${t2.name}`,
        detail: `Tool "${t2.name}" registered without a description; agents cannot select it safely.`,
        fixHint: `Add a clear description to WebMCP tool "${t2.name}".`,
        verifySpec: { url, layer: "agent:webmcp", checkId: `missing_description:${t2.name}` }
      })
    }

    if (DESTRUCTIVE_RE.test(`${t2.name} ${t2.description}`) && !t2.hasConfirmHint) {
      const hasConfirmParam = t2.allParams.some((p) => /confirm|dryrun|dry_run|idempotency/i.test(p))
      if (!hasConfirmParam) {
        findings.push({
          id: makeFindingId("agent:webmcp", `destructive_unconfirmed:${t2.name}`),
          layer: "agent:webmcp",
          kind: "bug",
          severity: "high",
          confidence: 0.92,
          impactScore: Math.round(severityWeight("high") + 18),
          title: `Destructive WebMCP tool "${t2.name}" lacks confirmation guard or destructiveHint`,
          attribution: `navigator.modelContext tool:${t2.name}`,
          detail: `Tool "${t2.name}" performs a destructive/financial action with no confirm/dryRun parameter and no annotations.destructiveHint.`,
          fixHint: `Add a confirm/dryRun parameter or set annotations.destructiveHint=true on "${t2.name}".`,
          verifySpec: { url, layer: "agent:webmcp", checkId: `destructive_unconfirmed:${t2.name}` }
        })
      }
    }
  }

  if (input.formRequiredFields.length > 0 && input.secondSnap.length > 0) {
    const nonDiagTools = input.secondSnap.filter((t) => !t.name.startsWith("diag_"))
    for (const tool of nonDiagTools) {
      if (tool.allParams.length === 0) continue
      const missingInTool = input.formRequiredFields.filter((f) => !tool.requiredParams.includes(f) && tool.allParams.includes(f))
      if (missingInTool.length > 0) {
        findings.push({
          id: makeFindingId("agent:webmcp", `schema_drift:${tool.name}:${missingInTool.join(",")}`),
          layer: "agent:webmcp",
          kind: "bug",
          severity: "high",
          confidence: 0.94,
          impactScore: Math.round(severityWeight("high") + 15),
          title: `WebMCP schema drift on "${tool.name}": form requires [${missingInTool.join(", ")}] but tool schema marks optional`,
          attribution: `navigator.modelContext tool:${tool.name}`,
          detail: `Visible form marks field(s) [${missingInTool.join(", ")}] required, while WebMCP tool "${tool.name}" omits them from inputSchema.required.`,
          fixHint: `Align inputSchema.required for "${tool.name}" with the form's required fields.`,
          verifySpec: { url, layer: "agent:webmcp", checkId: `schema_drift:${tool.name}:${missingInTool.join(",")}` }
        })
      }
    }
  }

  return findings
}

const WEBMCP_SHIM_SCRIPT = `(() => {
  if (window.__SCOUT_WEBMCP_SHIM__) return;
  const registry = new Map();
  const initialRegistry = new Map();
  const normalize = (t) => {
    const schema = t && t.inputSchema && typeof t.inputSchema === "object" ? t.inputSchema : {};
    const props = schema.properties && typeof schema.properties === "object" ? Object.keys(schema.properties) : [];
    const req = Array.isArray(schema.required) ? schema.required.map(String) : [];
    const ann = t && t.annotations && typeof t.annotations === "object" ? t.annotations : {};
    return {
      name: String(t && t.name || ""),
      description: String(t && t.description || ""),
      requiredParams: req,
      allParams: props,
      hasConfirmHint: Boolean(ann.destructiveHint || ann.requiresConfirmation)
    };
  };
  const captureInit = (tool) => {
    if (tool && tool.name && !initialRegistry.has(tool.name)) {
      initialRegistry.set(tool.name, normalize(tool));
    }
  };
  const wrapContext = (mc) => {
    if (!mc || mc.__scoutWrapped) return mc;
    const origReg = typeof mc.registerTool === "function" ? mc.registerTool.bind(mc) : null;
    if (origReg) {
      mc.registerTool = (tool) => {
        if (tool && tool.name) {
          registry.set(tool.name, tool);
          captureInit(tool);
        }
        return origReg(tool);
      };
    }
    mc.__scoutWrapped = true;
    return mc;
  };
  if (!navigator.modelContext) {
    try {
      Object.defineProperty(navigator, "modelContext", {
        configurable: true,
        writable: true,
        value: {
          registerTool(tool) {
            if (tool && tool.name) {
              registry.set(tool.name, tool);
              captureInit(tool);
            }
          },
          unregisterTool(name) {
            registry.delete(name);
          },
          listTools() {
            return Array.from(registry.values());
          }
        }
      });
    } catch {}
  } else {
    wrapContext(navigator.modelContext);
  }
  window.__SCOUT_WEBMCP_SHIM__ = {
    initialSnapshot() {
      return Array.from(initialRegistry.values());
    },
    snapshot() {
      const mc = navigator.modelContext;
      let raw = Array.from(registry.values());
      if (mc && typeof mc.listTools === "function") {
        try {
          const listed = mc.listTools();
          if (Array.isArray(listed) && listed.length > 0) raw = listed;
        } catch {}
      }
      return raw.map(normalize).filter((t) => t.name);
    }
  };
})();`

export const agentWebmcpLayer: ScoutLayer = {
  id: "agent:webmcp",
  kind: "bug",
  needs: ["dom"],
  beforeNavigate: async ({ page }) => {
    await page.addInitScript(WEBMCP_SHIM_SCRIPT)
  },
  run: async (ctx) => {
    const readSnap = async (kind: "initial" | "current"): Promise<WebMcpToolSnapshot[]> =>
      (await ctx.page
        .evaluate((k: string) => {
          const shim = (window as any).__SCOUT_WEBMCP_SHIM__
          if (!shim) return []
          return k === "initial" ? shim.initialSnapshot() : shim.snapshot()
        }, kind)
        .catch(() => [])) as WebMcpToolSnapshot[]

    const firstSnap = await readSnap("initial")
    await ctx.page.waitForTimeout(350)
    const secondSnap = await readSnap("current")

    const formRequiredFields = (await ctx.page
      .evaluate(() =>
        Array.from(document.querySelectorAll("form [required][name]"))
          .map((el) => el.getAttribute("name") ?? "")
          .filter(Boolean)
      )
      .catch(() => [])) as string[]

    return evaluateWebMcpContract(ctx.url, { firstSnap, secondSnap, formRequiredFields })
  }
}
