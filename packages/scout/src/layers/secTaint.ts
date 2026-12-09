import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

export const TAINT_CANARY = "SCOUT_TAINT_9F3A"
export const TAINT_XSS_PROBE = `<x-scout-taint data-k="${TAINT_CANARY}">`

const TAINT_INIT_SCRIPT = `(() => {
  if (window.__SCOUT_TAINT__) return;
  const XSS_PROBE = ${JSON.stringify(TAINT_XSS_PROBE)};
  const sinkHits = [];
  const record = (sink, target, snippet) => {
    if (typeof snippet !== "string" || !snippet.includes(XSS_PROBE)) return;
    sinkHits.push({ sink, target, snippet: snippet.slice(0, 140) });
  };
  const desc = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
  if (desc && desc.set) {
    Object.defineProperty(Element.prototype, "innerHTML", {
      configurable: true,
      get: desc.get,
      set(val) {
        const str = String(val ?? "");
        if (str.includes(XSS_PROBE)) {
          const id = this.id ? "#" + this.id : "";
          record("innerHTML", this.tagName.toLowerCase() + id, str);
        }
        return desc.set.call(this, val);
      }
    });
  }
  const origInsert = Element.prototype.insertAdjacentHTML;
  if (typeof origInsert === "function") {
    Element.prototype.insertAdjacentHTML = function (pos, html) {
      const str = String(html ?? "");
      if (str.includes(XSS_PROBE)) {
        const id = this.id ? "#" + this.id : "";
        record("insertAdjacentHTML", this.tagName.toLowerCase() + id, str);
      }
      return origInsert.call(this, pos, html);
    };
  }
  window.__SCOUT_TAINT__ = {
    getHits: () => sinkHits.slice()
  };
})();`

export interface TaintHit {
  readonly kind: "dom_xss_sink" | "agent_channel_taint"
  readonly sink: string
  readonly target: string
  readonly snippet: string
}

export const buildTaintFindings = (url: string, hits: readonly TaintHit[]): ScoutFinding[] =>
  hits.map((h) => {
    const isXss = h.kind === "dom_xss_sink"
    const severity = isXss ? "critical" : "high"
    return {
      id: makeFindingId("sec:taint", `${h.kind}:${h.sink}:${h.target}`),
      layer: "sec:taint",
      kind: "bug",
      severity,
      confidence: 0.99,
      impactScore: Math.round(severityWeight(severity) + 25),
      title: isXss
        ? `DOM-XSS taint flow: user input reached ${h.sink} on ${h.target}`
        : `Agent-channel prompt-injection flow: user input reached hidden ${h.sink} on ${h.target}`,
      attribution: `${h.sink} on ${h.target}`,
      detail: `Seeded canary ${TAINT_CANARY} flowed unsanitized into ${h.sink} (${h.target}): "${h.snippet}".`,
      fixHint: isXss
        ? `Replace ${h.sink} with textContent or a Trusted Types sanitizer on ${h.target}.`
        : `Strip or escape untrusted user input before writing it into ${h.sink} or hidden agent-readable DOM.`,
      verifySpec: {
        url,
        layer: "sec:taint",
        checkId: `${h.kind}:${h.sink}:${h.target}`
      }
    }
  })

export const secTaintLayer: ScoutLayer = {
  id: "sec:taint",
  kind: "bug",
  needs: ["dom"],
  beforeNavigate: async ({ page }) => {
    await page.addInitScript(TAINT_INIT_SCRIPT)
  },
  run: async (ctx) => {
    const rawHits = (await ctx.page
      .evaluate(({ canary, probe }: { canary: string; probe: string }) => {
        const hits: { kind: "dom_xss_sink" | "agent_channel_taint"; sink: string; target: string; snippet: string }[] = []
        const seen = new Set<string>()
        const push = (h: { kind: "dom_xss_sink" | "agent_channel_taint"; sink: string; target: string; snippet: string }) => {
          const k = `${h.kind}:${h.sink}:${h.target}`
          if (seen.has(k)) return
          seen.add(k)
          hits.push(h)
        }

        const inputs = Array.from(
          document.querySelectorAll("input[type='text'], input[type='search'], input:not([type]), textarea")
        ).slice(0, 4) as (HTMLInputElement | HTMLTextAreaElement)[]

        const originals = inputs.map((el) => ({ el, value: el.value }))
        for (const el of inputs) {
          el.value = probe
          el.dispatchEvent(new Event("input", { bubbles: true }))
          el.dispatchEvent(new Event("change", { bubbles: true }))
          const form = el.closest("form")
          if (form) {
            form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))
          }
        }

        const sinkHits = ((window as any).__SCOUT_TAINT__?.getHits?.() ?? []) as {
          sink: string
          target: string
          snippet: string
        }[]
        for (const s of sinkHits) {
          push({ kind: "dom_xss_sink", sink: s.sink, target: s.target, snippet: s.snippet })
        }

        const describe = (el: Element) => {
          const id = el.id ? `#${el.id}` : ""
          return `${el.tagName.toLowerCase()}${id}`
        }

        for (const el of Array.from(document.querySelectorAll("*"))) {
          if (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SCRIPT" || el.tagName === "STYLE") {
            continue
          }
          for (const attr of ["aria-label", "alt", "title"]) {
            const v = el.getAttribute(attr)
            if (v && v.includes(canary)) {
              push({
                kind: "agent_channel_taint",
                sink: `attr:${attr}`,
                target: describe(el),
                snippet: v.slice(0, 120)
              })
            }
          }
          const st = getComputedStyle(el)
          const hidden =
            el.hasAttribute("hidden") ||
            st.display === "none" ||
            st.visibility === "hidden" ||
            Number(st.opacity) < 0.05 ||
            parseFloat(st.fontSize) < 2
          if (hidden) {
            const directText = Array.from(el.childNodes)
              .filter((n) => n.nodeType === 3)
              .map((n) => n.textContent ?? "")
              .join("")
            if (directText.includes(canary)) {
              push({
                kind: "agent_channel_taint",
                sink: "hidden-dom-text",
                target: describe(el),
                snippet: directText.trim().slice(0, 120)
              })
            }
          }
        }

        for (const { el, value } of originals) {
          el.value = value
          el.dispatchEvent(new Event("input", { bubbles: true }))
        }
        return hits
      }, { canary: TAINT_CANARY, probe: TAINT_XSS_PROBE })
      .catch(() => [])) as TaintHit[]

    return buildTaintFindings(ctx.url, rawHits)
  }
}
