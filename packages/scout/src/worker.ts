import { isPreviewEnvironment } from "./index.ts"

export const AUTO_SCOUT_PATH = "/__scout/auto.js"

export type ScoutWorkerOptions = {
  readonly appName?: string
  readonly previewRef?: string
  readonly gitSha?: string
  readonly scriptPath?: string
  readonly isPreviewHost?: (hostname: string, url: URL) => boolean
}

export const renderAutoScoutScript = (options: ScoutWorkerOptions = {}): string => {
  const appName = JSON.stringify(options.appName ?? "preview-app")
  const previewRef = JSON.stringify(options.previewRef ?? "")
  const gitSha = JSON.stringify(options.gitSha ?? "preview")

  return `(() => {
  if (typeof window === "undefined" || window.__SCOUT__) return;
  const SECRET_RE = /(token|secret|cookie|password|passwd|auth|apikey|api_key|session|jwt|bearer|credit|ssn)/i;
  const redact = (v) => {
    if (v === null || v === undefined) return v;
    if (Array.isArray(v)) return v.map(redact);
    if (typeof v === "object") {
      const o = {};
      for (const [k, val] of Object.entries(v)) o[k] = SECRET_RE.test(k) ? "[REDACTED]" : redact(val);
      return o;
    }
    return v;
  };
  const stable = (v) => {
    if (v === null || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
    return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + stable(v[k])).join(",") + "}";
  };
  const hashState = (v) => {
    const s = stable(v);
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  };

  let seq = 0;
  const errors = [];
  const network = [];
  const faults = [];
  const customInvariants = [];
  const customActions = [];

  const origErr = console.error.bind(console);
  console.error = (...args) => {
    errors.push({ id: ++seq, source: "console", message: args.map((a) => typeof a === "string" ? a : JSON.stringify(a)).join(" ").slice(0, 400), timestamp: new Date().toISOString() });
    if (errors.length > 40) errors.shift();
    origErr(...args);
  };
  window.addEventListener("error", (e) => {
    errors.push({ id: ++seq, source: "window", message: String(e.message || "Unhandled error").slice(0, 400), timestamp: new Date().toISOString() });
  });
  window.addEventListener("unhandledrejection", (e) => {
    errors.push({ id: ++seq, source: "rejection", message: String(e.reason || "Unhandled rejection").slice(0, 400), timestamp: new Date().toISOString() });
  });

  if (typeof window.fetch === "function") {
    const origFetch = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const started = performance.now();
      const method = ((init && init.method) || "GET").toUpperCase();
      const rawUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      let safeUrl = rawUrl;
      try {
        const u = new URL(rawUrl, location.origin);
        for (const k of Array.from(u.searchParams.keys())) {
          if (SECRET_RE.test(k)) u.searchParams.set(k, "REDACTED");
        }
        safeUrl = u.pathname + u.search;
      } catch {}

      const idx = faults.findIndex((r) => safeUrl.includes(r.match) || rawUrl.includes(r.match));
      const active = idx >= 0 ? faults[idx] : null;
      if (active && active.once) faults.splice(idx, 1);
      if (active && active.delayMs > 0) await new Promise((r) => setTimeout(r, active.delayMs));
      if (active && active.networkError) {
        network.push({ id: ++seq, method, url: safeUrl, status: 0, ok: false, durationMs: Math.round(performance.now() - started), faultId: active.id, error: "Injected network error" });
        throw new Error("Injected network error (" + active.id + ")");
      }
      if (active && active.status >= 400) {
        const res = new Response(JSON.stringify({ error: "injected_fault_" + active.status, faultId: active.id }), { status: active.status, headers: { "Content-Type": "application/json" } });
        network.push({ id: ++seq, method, url: safeUrl, status: res.status, ok: false, durationMs: Math.round(performance.now() - started), faultId: active.id });
        return res;
      }
      try {
        const res = await origFetch(input, init);
        network.push({ id: ++seq, method, url: safeUrl, rawKey: method + " " + hashState(rawUrl), status: res.status, ok: res.status < 400, durationMs: Math.round(performance.now() - started), atMs: Math.round(started), faultId: active ? active.id : null });
        if (network.length > 80) network.shift();
        return res;
      } catch (err) {
        network.push({ id: ++seq, method, url: safeUrl, status: 0, ok: false, durationMs: Math.round(performance.now() - started), atMs: Math.round(started), faultId: active ? active.id : null, error: String(err) });
        throw err;
      }
    };
  }

  const isVisibleControl = (el) => {
    if (!el || el.closest("[aria-hidden='true'], [inert]")) return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.pointerEvents === "none" || parseFloat(style.opacity || "1") <= 0.01) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return false;
    if (rect.bottom <= 0 || rect.top >= window.innerHeight || rect.right <= 0 || rect.left >= window.innerWidth) return false;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let parent = el.parentElement;
    while (parent && parent !== document.body) {
      const ps = getComputedStyle(parent);
      if (ps.visibility === "hidden" || ps.pointerEvents === "none" || parseFloat(ps.opacity || "1") <= 0.01) return false;
      const clipsX = ps.overflowX === "hidden" || ps.overflowX === "clip" || ps.overflowX === "auto" || ps.overflowX === "scroll";
      const clipsY = ps.overflowY === "hidden" || ps.overflowY === "clip" || ps.overflowY === "auto" || ps.overflowY === "scroll";
      if (clipsX || clipsY) {
        const pr = parent.getBoundingClientRect();
        if (clipsX && (cx <= pr.left + 1 || cx >= pr.right - 1)) return false;
        if (clipsY && (cy <= pr.top + 1 || cy >= pr.bottom - 1)) return false;
      }
      parent = parent.parentElement;
    }
    return true;
  };

  const findActiveDialogRoot = () => {
    const candidates = Array.from(document.querySelectorAll("[role='dialog'], [aria-modal='true'], dialog[open]")).filter((el) => {
      if (el.closest("[aria-hidden='true'], [inert]")) return false;
      const st = getComputedStyle(el);
      if (st.display === "none" || st.visibility === "hidden" || st.pointerEvents === "none" || parseFloat(st.opacity || "1") <= 0.01) return false;
      const r = el.getBoundingClientRect();
      return r.width > 40 && r.height > 40 && r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight;
    });
    return candidates.length ? candidates[candidates.length - 1] : null;
  };

  const findOccludedControls = () => {
    const blocked = [];
    const root = findActiveDialogRoot() || document;
    const els = Array.from(root.querySelectorAll("button, a[href], [role='button'], [data-scout-action]"));
    for (const el of els.slice(0, 60)) {
      if (!isVisibleControl(el)) continue;
      const rect = el.getBoundingClientRect();
      const cx = Math.min(window.innerWidth - 1, Math.max(0, rect.left + rect.width / 2));
      const cy = Math.min(window.innerHeight - 1, Math.max(0, rect.top + rect.height / 2));
      const top = document.elementFromPoint(cx, cy);
      if (top && top !== el && !el.contains(top) && !top.contains(el)) {
        blocked.push((el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40));
      }
    }
    return blocked;
  };

  const findDuplicateFetches = () => {
    const bursts = new Map();
    const dups = [];
    for (const n of network) {
      if (n.method !== "GET" || !n.ok || n.faultId) continue;
      const key = n.rawKey || (n.method + " " + n.url);
      const times = bursts.get(key) || [];
      const recent = times.filter((t) => n.atMs - t <= 2500);
      recent.push(n.atMs);
      bursts.set(key, recent);
      if (recent.length === 2) dups.push(n.method + " " + n.url);
    }
    return dups;
  };

  const UNSAFE_ACTION_RE = /(sign out|log out|logout|delete|remove|destroy|erase|pop out|open in new|new window|retry|regenerate|resend|send|submit|archive|pin|unpin|fork|branch|rename|copy)/i;

  const discoverDomActions = () => {
    const out = [];
    const seen = new Set();
    const els = Array.from(document.querySelectorAll("[data-scout-action], [role='tab'], nav button, nav a[href], header button, header a[href]"));
    for (const el of els) {
      if (!isVisibleControl(el) || el.disabled) continue;
      if (el.tagName === "A" && el.getAttribute("target") === "_blank") continue;
      const explicit = el.getAttribute("data-scout-action");
      const label = (explicit || el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 32);
      if (!label || seen.has(label) || UNSAFE_ACTION_RE.test(label)) continue;
      seen.add(label);
      out.push({
        name: "click:" + label,
        description: "Click discovered UI control: " + label,
        examples: [{}],
        run: async () => {
          el.click();
          await new Promise((r) => setTimeout(r, 260));
          return { clicked: label, pathname: location.pathname };
        }
      });
      if (out.length >= 8) break;
    }
    return out;
  };

  const getState = () => {
    const customState = typeof window.__SCOUT_STATE__ === "function" ? window.__SCOUT_STATE__() : {};
    const overflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth));
    const dialogs = document.querySelectorAll("[role='dialog'], dialog[open]").length;
    const activeTab = document.querySelector("[role='tab'][aria-selected='true']");
    return redact({
      pathname: location.pathname,
      search: location.search,
      title: document.title,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      overflowPx,
      openDialogs: dialogs,
      activeTab: activeTab ? (activeTab.textContent || "").trim().slice(0, 40) : null,
      errorCount: errors.length,
      failedFetchCount: network.filter((n) => !n.ok).length,
      ...customState
    });
  };

  const controlLabel = (el) => (el.getAttribute("aria-label") || el.getAttribute("placeholder") || el.textContent || el.tagName).trim().slice(0, 40);

  const findClippedFocusRing = () => {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return null;
    if (!el.matches("input, textarea, select, button, a[href], [tabindex]")) return null;
    if (!isVisibleControl(el)) return null;
    const cs = getComputedStyle(el);
    const ow = cs.outlineStyle && cs.outlineStyle !== "none" ? (parseFloat(cs.outlineWidth) || 0) : 0;
    const oo = parseFloat(cs.outlineOffset) || 0;
    const outlineOutset = ow > 0 ? Math.max(0, ow + oo) : 0;
    let shadowOutset = 0;
    if (cs.boxShadow && cs.boxShadow !== "none" && !cs.boxShadow.includes("inset")) {
      const m = cs.boxShadow.match(/0px\\s+0px\\s+(\\d+(?:\\.\\d+)?)px\\s+(\\d+(?:\\.\\d+)?)px/);
      if (m) shadowOutset = (parseFloat(m[1]) || 0) + (parseFloat(m[2]) || 0);
    }
    const ringOutset = Math.max(outlineOutset, shadowOutset);
    if (ringOutset < 1.5) return null;
    const r = el.getBoundingClientRect();
    let cur = el.parentElement;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const pcs = getComputedStyle(cur);
      const clipX = /hidden|auto|scroll|clip/.test(pcs.overflowX || pcs.overflow || "");
      const clipY = /hidden|auto|scroll|clip/.test(pcs.overflowY || pcs.overflow || "");
      if (clipX || clipY) {
        const pr = cur.getBoundingClientRect();
        const pad = ringOutset - 0.5;
        const leftGap = r.left - pr.left;
        const rightGap = pr.right - r.right;
        const topGap = r.top - pr.top;
        const bottomGap = pr.bottom - r.bottom;
        if (clipX && leftGap >= -1 && leftGap < pad) return { label: controlLabel(el), side: "left", clearance: Math.round(leftGap), needed: Math.ceil(ringOutset), ancestor: cur.className || cur.tagName.toLowerCase() };
        if (clipX && rightGap >= -1 && rightGap < pad) return { label: controlLabel(el), side: "right", clearance: Math.round(rightGap), needed: Math.ceil(ringOutset), ancestor: cur.className || cur.tagName.toLowerCase() };
        if (clipY && topGap >= -1 && topGap < pad) return { label: controlLabel(el), side: "top", clearance: Math.round(topGap), needed: Math.ceil(ringOutset), ancestor: cur.className || cur.tagName.toLowerCase() };
        if (clipY && bottomGap >= -1 && bottomGap < pad) return { label: controlLabel(el), side: "bottom", clearance: Math.round(bottomGap), needed: Math.ceil(ringOutset), ancestor: cur.className || cur.tagName.toLowerCase() };
      }
      cur = cur.parentElement;
    }
    return null;
  };

  const findOccludedModal = () => {
    const modals = Array.from(document.querySelectorAll("dialog[open], [role='dialog'][aria-modal='true']")).filter((el) => isVisibleControl(el));
    if (modals.length <= 1) return null;
    for (const m of modals) {
      const r = m.getBoundingClientRect();
      const x = Math.min(window.innerWidth - 4, Math.max(4, r.left + r.width / 2));
      const y = Math.min(window.innerHeight - 4, Math.max(4, r.top + Math.min(24, r.height / 2)));
      const hit = document.elementFromPoint(x, y);
      if (hit && !m.contains(hit) && hit !== m) {
        const blocker = hit.closest("dialog[open], [role='dialog'][aria-modal='true']");
        if (blocker && blocker !== m && !blocker.contains(m)) {
          return { occluded: controlLabel(m), blocker: controlLabel(blocker) };
        }
      }
    }
    return null;
  };

  const relLuminance = (rgb) => {
    const m = rgb && rgb.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/);
    if (!m) return null;
    if (m[4] !== undefined && parseFloat(m[4]) < 0.25) return null;
    const ch = [m[1], m[2], m[3]].map((v) => {
      const c = Number(v) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
  };

  const findLowContrastControls = () => {
    const scopeRoot = findActiveDialogRoot() || document.body;
    const nodes = Array.from(scopeRoot.querySelectorAll("button, [role='tab'], a[href]")).slice(0, 60);
    const bad = [];
    for (const el of nodes) {
      if (!isVisibleControl(el) || el.disabled) continue;
      const text = (el.textContent || "").trim();
      if (!text) continue;
      const cs = getComputedStyle(el);
      const l1 = relLuminance(cs.color);
      let bg = cs.backgroundColor;
      let cur = el;
      while (cur && (!bg || bg === "rgba(0, 0, 0, 0)" || bg === "transparent")) {
        cur = cur.parentElement;
        if (cur) bg = getComputedStyle(cur).backgroundColor;
      }
      const l2 = relLuminance(bg);
      if (l1 === null || l2 === null) continue;
      const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      if (ratio < 3.0) bad.push(text.slice(0, 28) + " (" + ratio.toFixed(2) + ":1)");
    }
    return bad;
  };

  const evaluateInvariants = () => {
    const checks = [];
    for (const def of customInvariants) {
      try {
        checks.push({ id: def.id, title: def.title, severity: def.severity || "high", ...def.check() });
      } catch (err) {
        checks.push({ id: def.id, title: def.title, severity: "high", ok: false, expected: "invariant without error", actual: String(err), detail: "Invariant threw exception." });
      }
    }
    checks.push({
      id: "zero_console_errors",
      title: "Zero console errors or unhandled rejections",
      severity: "high",
      ok: errors.length === 0,
      expected: "0 runtime errors",
      actual: errors.length + " error(s)",
      detail: errors.length === 0 ? "No runtime errors observed." : errors.slice(-3).map((e) => e.source + ": " + e.message).join("; ")
    });
    const failed = network.filter((n) => !n.ok);
    checks.push({
      id: "zero_failed_fetches",
      title: "No failed or swallowed HTTP requests",
      severity: "high",
      ok: failed.length === 0,
      expected: "0 failed fetch requests",
      actual: failed.length + " failed request(s)",
      detail: failed.length === 0 ? "All fetch requests returned 2xx." : failed.slice(-4).map((f) => f.method + " " + f.url + " -> " + (f.status || "ERR")).join("; ")
    });
    const overflowPx = Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth));
    checks.push({
      id: "no_horizontal_overflow",
      title: "Zero horizontal layout overflow",
      severity: "medium",
      ok: overflowPx <= 2,
      expected: "scrollWidth <= innerWidth (+2px)",
      actual: overflowPx + "px overflow",
      detail: overflowPx <= 2 ? "Document fits viewport cleanly." : "Document overflows horizontally by " + overflowPx + "px."
    });
    const blocked = findOccludedControls();
    checks.push({
      id: "no_occluded_controls",
      title: "Visible primary controls are clickable (not occluded)",
      severity: "medium",
      ok: blocked.length === 0,
      expected: "0 occluded visible controls",
      actual: blocked.length + " occluded control(s)",
      detail: blocked.length === 0 ? "All sampled visible controls pass elementFromPoint." : "Occluded controls: " + blocked.slice(0, 5).join(", ")
    });
    const dupFetches = findDuplicateFetches();
    checks.push({
      id: "no_duplicate_fetches",
      title: "No redundant identical GET bursts within 2.5s",
      severity: "low",
      ok: dupFetches.length === 0,
      expected: "0 duplicate GET bursts",
      actual: dupFetches.length + " duplicate burst(s)",
      detail: dupFetches.length === 0 ? "No duplicate GET requests within 2.5s." : "Duplicate GET bursts: " + dupFetches.slice(0, 4).join(", ")
    });
    const failedMutations = network.filter((n) => !n.ok && n.method !== "GET" && n.method !== "HEAD" && !/\\/api\\/errors\\b/.test(n.url));
    const hasVisibleErrorUi = Boolean(
      document.querySelector("[role='alert'], .text-bad, [data-toast-kind='error'], [data-scout-error]") ||
      /(couldn't|failed|error|unable|unavailable|retry|could not)/i.test((document.body && document.body.innerText) || "")
    );
    checks.push({
      id: "no_silent_mutation_failure",
      title: "Failed write mutations surface visible feedback",
      severity: "high",
      ok: failedMutations.length === 0 || hasVisibleErrorUi,
      expected: "Every failed write surfaces visible error feedback",
      actual: failedMutations.length === 0 ? "0 failed writes" : failedMutations.length + " failed write(s), visibleError=" + hasVisibleErrorUi,
      detail: failedMutations.length === 0
        ? "No failed write mutations."
        : hasVisibleErrorUi
          ? "Failed write surfaced visible feedback."
          : "Silently swallowed failed write(s): " + failedMutations.slice(-3).map((f) => f.method + " " + f.url + " -> " + (f.status || "ERR")).join("; ")
    });
    const clippedFocus = findClippedFocusRing();
    checks.push({
      id: "no_clipped_focus_ring",
      title: "Focused control ring is not clipped by an overflow ancestor",
      severity: "medium",
      ok: !clippedFocus,
      expected: "Focused control has room for its focus ring inside scroll/overflow containers",
      actual: clippedFocus ? clippedFocus.label + " clipped on " + clippedFocus.side + " (" + clippedFocus.clearance + "px < " + clippedFocus.needed + "px)" : "no clipped focus ring",
      detail: clippedFocus
        ? "Focus ring on '" + clippedFocus.label + "' is clipped on " + clippedFocus.side + " (" + clippedFocus.clearance + "px clearance, needs " + clippedFocus.needed + "px inside " + clippedFocus.ancestor + ")."
        : "Focused control ring is unclipped."
    });
    const occludedModal = findOccludedModal();
    checks.push({
      id: "no_occluded_modal",
      title: "No open modal is hidden behind another modal",
      severity: "high",
      ok: !occludedModal,
      expected: "Every open modal dialog is reachable and not hidden behind another dialog",
      actual: occludedModal ? "'" + occludedModal.occluded + "' occluded by '" + occludedModal.blocker + "'" : "0 occluded modals",
      detail: occludedModal
        ? "Modal '" + occludedModal.occluded + "' is open behind '" + occludedModal.blocker + "' (unreachable & traps Escape)."
        : "No occluded modal dialogs."
    });
    const lowContrast = findLowContrastControls();
    checks.push({
      id: "no_low_contrast_controls",
      title: "Visible text buttons meet >= 3.0:1 contrast",
      severity: "medium",
      ok: lowContrast.length === 0,
      expected: "All visible text controls >= 3.0:1 contrast",
      actual: lowContrast.length === 0 ? "all controls >= 3.0:1" : lowContrast.length + " low-contrast control(s)",
      detail: lowContrast.length === 0 ? "All sampled visible controls meet contrast floor." : "Low-contrast controls: " + lowContrast.slice(0, 4).join(", ")
    });
    return checks;
  };

  const getAllActions = () => [...customActions, ...discoverDomActions()];
  const ref = ${previewRef} || location.host;

  const callTool = async (name, input = {}) => {
    if (name === "diag_state") {
      const state = getState();
      return { appName: ${appName}, previewRef: ref, redacted: true, stateHash: hashState(state), state };
    }
    if (name === "diag_health") {
      const failed = network.filter((n) => !n.ok);
      return {
        appName: ${appName},
        previewRef: ref,
        gitSha: ${gitSha},
        errorCount: errors.length,
        failedFetchCount: failed.length,
        activeFaultCount: faults.length,
        overflowPx: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
        errors: errors.slice(-10),
        failedFetches: failed.slice(-10),
        recentFetches: network.slice(-10)
      };
    }
    if (name === "diag_invariants") {
      const checks = evaluateInvariants();
      const failing = checks.filter((c) => !c.ok);
      return { appName: ${appName}, previewRef: ref, stateHash: hashState(getState()), ok: failing.length === 0, passedCount: checks.length - failing.length, failingCount: failing.length, failingIds: failing.map((c) => c.id), checks };
    }
    if (name === "diag_actions") {
      return { appName: ${appName}, previewRef: ref, supportsReset: true, actions: getAllActions().map((a) => ({ name: a.name, description: a.description, examples: a.examples || [{}] })) };
    }
    if (name === "diag_action") {
      const actionName = String(input.name || "");
      if (actionName === "__reset__") {
        errors.length = 0;
        network.length = 0;
        faults.length = 0;
        try {
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
          document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        } catch {}
        await new Promise((r) => setTimeout(r, 180));
        if (typeof window.__SCOUT_RESET__ === "function") await window.__SCOUT_RESET__();
        return { action: "__reset__", ok: true, stateHash: hashState(getState()) };
      }
      const action = getAllActions().find((a) => a.name === actionName);
      if (!action) return { ok: false, error: "unknown_action", available: getAllActions().map((a) => a.name) };
      const result = await action.run(input.params || {});
      return { action: action.name, ok: true, stateHash: hashState(getState()), result: redact(result) };
    }
    if (name === "diag_fault") {
      if (input.clear === true) { faults.length = 0; return { ok: true, activeFaults: [] }; }
      if (!input.match) return { ok: true, activeFaults: [...faults] };
      const rule = { id: input.id || ("fault_" + (++seq)), match: String(input.match), status: input.status, delayMs: input.delayMs, once: Boolean(input.once), networkError: Boolean(input.networkError) };
      faults.push(rule);
      return { ok: true, added: rule, activeFaults: [...faults] };
    }
    if (name === "diag_repro_ticket") {
      const checks = evaluateInvariants();
      const failing = checks.filter((c) => !c.ok);
      const state = getState();
      const hash = hashState(state);
      const lines = [
        "## [" + ${appName} + "] " + failing.length + " invariant failure(s) on " + ref,
        "- State hash: \`" + hash + "\`",
        ...(failing.length === 0 ? ["- All invariants passed."] : failing.map((f) => "- **" + f.id + "** (" + f.severity + "): " + f.detail))
      ];
      return { title: "[" + ${appName} + "] " + failing.length + " failure(s) on " + ref, failingCount: failing.length, failingIds: failing.map((f) => f.id), stateHash: hash, markdown: lines.join("\\n"), stateSnapshot: state };
    }
    return { error: "unknown_tool", tool: name };
  };

  const toolNames = ["diag_state", "diag_health", "diag_invariants", "diag_actions", "diag_action", "diag_fault", "diag_repro_ticket"];
  window.__SCOUT__ = {
    appName: ${appName},
    previewRef: ref,
    tools: toolNames,
    callTool,
    registerInvariant: (def) => { customInvariants.push(def); },
    registerAction: (def) => { customActions.push(def); }
  };

  const registerHost = (host) => {
    if (!host) return;
    const tools = toolNames.map((n) => ({ name: n, description: "scout WebMCP tool " + n, inputSchema: { type: "object" }, execute: (a) => callTool(n, a || {}) }));
    try {
      if (typeof host.provideContext === "function") host.provideContext({ tools });
      else if (typeof host.registerTool === "function") tools.forEach((t) => host.registerTool(t));
    } catch {}
  };
  registerHost(document.modelContext);
  registerHost(navigator.modelContext);
})();
`
}

type HTMLRewriterLike = {
  on: (selector: string, handler: { element: (el: { append: (html: string, opts: { html: boolean }) => void }) => void }) => HTMLRewriterLike
  transform: (response: Response) => Response
}

export const maybeInjectScoutPreview = async (
  request: Request,
  response: Response,
  options: ScoutWorkerOptions = {}
): Promise<Response> => {
  const url = new URL(request.url)
  const checkPreview = options.isPreviewHost ?? ((host: string, u: URL) => isPreviewEnvironment(host, u.search))
  if (!checkPreview(url.hostname, url)) {
    return response
  }

  const scriptPath = options.scriptPath ?? AUTO_SCOUT_PATH
  if (url.pathname === scriptPath) {
    return new Response(
      renderAutoScoutScript({ ...options, previewRef: options.previewRef ?? url.host }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-store"
        }
      }
    )
  }

  const contentType = response.headers.get("content-type") ?? ""
  if (!contentType.includes("text/html")) {
    return response
  }

  const tag = `<script type="module" src="${scriptPath}"></script>`
  const RewriterCtor = (globalThis as unknown as { HTMLRewriter?: new () => HTMLRewriterLike }).HTMLRewriter
  if (RewriterCtor) {
    return new RewriterCtor()
      .on("head", {
        element(el) {
          el.append(tag, { html: true })
        }
      })
      .transform(response)
  }

  const html = await response.text()
  const injected = html.includes("</head>") ? html.replace("</head>", `${tag}</head>`) : `${tag}${html}`
  const headers = new Headers(response.headers)
  headers.delete("content-length")
  return new Response(injected, { status: response.status, headers })
}
