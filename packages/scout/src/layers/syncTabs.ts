import { makeFindingId, severityWeight, type ScoutFinding, type ScoutLayer } from "./types.ts"

export interface SyncTabsIssue {
  readonly kind: "logout_desync" | "idb_version_blocked"
  readonly detail: string
  readonly fixHint: string
}

export const buildSyncTabsFindings = (url: string, issues: readonly SyncTabsIssue[]): ScoutFinding[] =>
  issues.map((i) => ({
    id: makeFindingId("sync:tabs", i.kind),
    layer: "sync:tabs",
    kind: "bug",
    severity: "high",
    confidence: 0.97,
    impactScore: Math.round(severityWeight("high") + 24),
    title:
      i.kind === "logout_desync"
        ? "Multi-tab auth desync: logout in Tab A left Tab B showing authenticated session"
        : "Multi-tab IndexedDB deadlock: Tab B upgrade blocked because Tab A lacks onversionchange",
    attribution: `sync:tabs ${i.kind}`,
    detail: i.detail,
    fixHint: i.fixHint,
    verifySpec: { url, layer: "sync:tabs", checkId: i.kind }
  }))

export const syncTabsLayer: ScoutLayer = {
  id: "sync:tabs",
  kind: "bug",
  needs: ["dom", "multipage"],
  exclusive: ["storage"],
  run: async (ctx) => {
    if (!ctx.actors) return []
    const issues: SyncTabsIssue[] = []
    const tabB = await ctx.actors.spawn({ sameContext: true })

    try {
      await tabB.page.goto(ctx.url, { waitUntil: "domcontentloaded", timeout: 12000 })
      await tabB.page.waitForTimeout(300)

      const idbProbe = (await ctx.page
        .evaluate(async () => {
          if (typeof indexedDB === "undefined" || typeof indexedDB.databases !== "function") return null
          try {
            const dbs = await indexedDB.databases()
            const first = dbs.find((d) => d.name && d.version)
            return first ? { name: first.name!, version: first.version! } : null
          } catch {
            return null
          }
        })
        .catch(() => null)) as { name: string; version: number } | null

      if (idbProbe) {
        ctx.trace?.emit("sync:idb_probe", idbProbe)
        const blocked = (await tabB.page
          .evaluate(
            ({ name, version }: { name: string; version: number }) =>
              new Promise<boolean>((resolve) => {
                let done = false
                const finish = (val: boolean) => {
                  if (done) return
                  done = true
                  resolve(val)
                }
                const timer = setTimeout(() => finish(true), 700)
                try {
                  const req = indexedDB.open(name, version + 1)
                  req.onblocked = () => {
                    clearTimeout(timer)
                    finish(true)
                  }
                  req.onsuccess = () => {
                    clearTimeout(timer)
                    try {
                      req.result.close()
                    } catch {}
                    finish(false)
                  }
                  req.onerror = () => {
                    clearTimeout(timer)
                    finish(false)
                  }
                } catch {
                  clearTimeout(timer)
                  finish(false)
                }
              }),
            idbProbe
          )
          .catch(() => false)) as boolean

        if (blocked) {
          issues.push({
            kind: "idb_version_blocked",
            detail: `Opening IndexedDB "${idbProbe.name}" at v${idbProbe.version + 1} in Tab B fired onblocked because Tab A held v${idbProbe.version} open without closing on onversionchange.`,
            fixHint: `Add db.onversionchange = () => db.close() on "${idbProbe.name}" so multi-tab schema upgrades never deadlock.`
          })
        }
      }

      const logoutSel = (await ctx.page
        .evaluate(() => {
          const isVis = (el: Element) => {
            const s = getComputedStyle(el)
            if (s.display === "none" || s.visibility === "hidden") return false
            const r = el.getBoundingClientRect()
            return r.width > 0 && r.height > 0
          }
          const explicit = document.querySelector("[data-logout], button[data-testid*='logout' i]")
          const byText = Array.from(document.querySelectorAll("button, a")).find(
            (el) => isVis(el) && /\b(sign\s*out|log\s*out|logout)\b/i.test(el.textContent ?? "")
          )
          const btn = explicit ?? byText
          if (!btn) return null
          if (btn.id) return `#${btn.id}`
          const tid = btn.getAttribute("data-testid")
          if (tid) return `[data-testid="${tid}"]`
          return explicit ? "[data-logout]" : null
        })
        .catch(() => null)) as string | null

      if (logoutSel) {
        const readAuthState = (p: any) =>
          p
            .evaluate(() => {
              const el = document.querySelector("[data-auth-state]")
              if (el) return el.getAttribute("data-auth-state")
              const txt = (document.body?.innerText ?? "").toLowerCase()
              if (/\bsigned\s+in\b|\blogged\s+in\b/.test(txt)) return "authed"
              if (/\bsigned\s+out\b|\blogged\s+out\b/.test(txt)) return "logged-out"
              return null
            })
            .catch(() => null)

        const bBefore = await readAuthState(tabB.page)
        ctx.trace?.emit("sync:logout_tab_a", { selector: logoutSel })
        await ctx.page.locator(logoutSel).first().click({ timeout: 1500 }).catch(() => {})
        await ctx.page.waitForTimeout(250)
        const aAfter = await readAuthState(ctx.page)
        const bAfter = await readAuthState(tabB.page)

        if (bBefore === "authed" && aAfter === "logged-out" && bAfter === "authed") {
          issues.push({
            kind: "logout_desync",
            detail: `Logging out in Tab A transitioned Tab A to logged-out, but Tab B stayed in data-auth-state="authed" with no cross-tab BroadcastChannel/storage sync.`,
            fixHint: "Broadcast logout events via BroadcastChannel or window.addEventListener('storage') so all open tabs clear authenticated UI immediately."
          })
        }
      }
    } finally {
      await tabB.close()
    }

    return buildSyncTabsFindings(ctx.url, issues)
  }
}
