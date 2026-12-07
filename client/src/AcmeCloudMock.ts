import { Html } from "@effect/ui/html"
import { ScoutMessage, type ScoutModelType } from "./runtime"

const _Dummy = Html.component({
  name: "AcmeCloudMockHelper",
  model: {} as never,
  message: ScoutMessage
})

type H = Parameters<Parameters<typeof _Dummy.fragment>[0]>[0]

export const renderAcmeCloudMock = (
  h: H,
  model: ScoutModelType,
  formatDollars: (cents: number) => string,
  ringFor: (ctrl: string) => string,
  activeBugs: number
) =>
  h.div
    .attr("style", "background-image: radial-gradient(#cbd5e1 1px, transparent 1px); background-size: 16px 16px;")
    .class("border-b border-[#e5ddd0] bg-[#eef2f6] p-4 sm:p-6")
    .children(
      h.div.class("mb-2 flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-[#64748b]").children(
        h.span.children("Target site sandbox · isolated preview"),
        h.span.children("interactive mockup")
      ),
      h.div
        .attr("id", "preview-pane")
        .class("overflow-hidden rounded-xl border border-[#cbd5e1] bg-white font-sans text-[#0f172a] shadow-[0_10px_30px_-14px_rgba(15,23,42,0.22)]")
        .children(
          h.div.class("flex items-center gap-3 border-b border-[#e2e8f0] bg-[#f8fafc] px-3.5 py-2").children(
            h.div.class("flex items-center gap-1.5").children(
              h.span.class("h-2.5 w-2.5 rounded-full bg-[#f87171]").children(),
              h.span.class("h-2.5 w-2.5 rounded-full bg-[#fbbf24]").children(),
              h.span.class("h-2.5 w-2.5 rounded-full bg-[#4ade80]").children()
            ),
            h.div.class("flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-[#e2e8f0] bg-white px-2.5 py-1 text-[11px] text-[#475569]").children(
              h.span
                .attr("id", "preview-pulse")
                .class(
                  `inline-block h-2 w-2 shrink-0 rounded-full ${
                    activeBugs === 0 ? "bg-[#22c55e]" : "bg-[#4f46e5]"
                  }${ringFor("pulse")}`
                )
                .children(),
              h.span.class("truncate").children("https://pr-42.acme-cloud.pages.dev/billing")
            ),
            h.span.class("hidden rounded-full bg-[#eef2ff] px-2 py-0.5 text-[10px] font-semibold text-[#4338ca] sm:inline").children(
              "Acme Cloud"
            )
          ),
          h.div.class("space-y-4 p-4 sm:p-5").children(
            h.div.class("flex flex-wrap items-center justify-between gap-3").children(
              h.div.class("flex items-center gap-2.5").children(
                h.div.class("flex h-7 w-7 items-center justify-center rounded-lg bg-[#4f46e5] text-xs font-bold text-white").children("◆"),
                h.div.children(
                  h.div.class("text-sm font-semibold tracking-tight text-[#0f172a]").children("Acme Cloud · Pro Plan"),
                  h.div.class("text-[11px] text-[#64748b]").children("Instant edge deploy & team seats")
                )
              ),
              h.div
                .class(`inline-flex rounded-full border border-[#cbd5e1] bg-[#f1f5f9] p-0.5 text-[11px] font-medium${ringFor("billing")}`)
                .children(
                  h.button
                    .attr("type", "button")
                    .on("click", ScoutMessage.SelectedBilling({ cycle: "monthly" }))
                    .class(
                      `cursor-pointer rounded-full px-3 py-1 transition ${
                        model.billingCycle === "monthly" ? "bg-[#4f46e5] text-white shadow-xs" : "text-[#475569] hover:text-[#0f172a]"
                      }`
                    )
                    .children("Monthly"),
                  h.button
                    .attr("type", "button")
                    .on("click", ScoutMessage.SelectedBilling({ cycle: "annual" }))
                    .class(
                      `cursor-pointer rounded-full px-3 py-1 transition ${
                        model.billingCycle === "annual" ? "bg-[#4f46e5] text-white shadow-xs" : "text-[#475569] hover:text-[#0f172a]"
                      }`
                    )
                    .children("Annual")
                )
            ),
            h.div.class("flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] px-4 py-3").children(
              h.div.class("flex flex-wrap items-center gap-3").children(
                h.div.children(
                  h.div.class("text-xl font-bold tracking-tight text-[#0f172a] tabular-nums").children(
                    `${formatDollars(model.uiTotalCents)}${model.billingCycle === "annual" ? "/yr" : "/mo"}`
                  ),
                  h.div.class("text-[11px] text-[#64748b]").children(
                    model.appliedCoupon
                      ? `${model.appliedCoupon} applied · 50% off`
                      : model.billingCycle === "annual"
                        ? "Billed annually · 2 months free"
                        : "Billed monthly · Cancel anytime"
                  )
                ),
                h.button
                  .attr("type", "button")
                  .on("click", ScoutMessage.AppliedCoupon({ code: model.appliedCoupon ? "" : "SAVE50" }))
                  .class(
                    `cursor-pointer rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                      model.appliedCoupon
                        ? "border-[#a5b4fc] bg-[#eef2ff] text-[#4338ca]"
                        : "border-[#cbd5e1] bg-white text-[#334155] hover:border-[#4f46e5]"
                    }${ringFor("coupon")}`
                  )
                  .children(model.appliedCoupon ? `Coupon ${model.appliedCoupon} ✓` : "Apply SAVE50")
              ),
              h.button
                .attr("type", "button")
                .on("click", ScoutMessage.OrderSubmitted())
                .class(
                  `cursor-pointer rounded-full px-4 py-2 text-xs font-semibold text-white shadow-xs transition ${
                    model.submittedOrderCount > 0 ? "bg-[#16a34a] hover:bg-[#15803d]" : "bg-[#4f46e5] hover:bg-[#4338ca]"
                  }${ringFor("submit")}`
                )
                .children(model.submittedOrderCount === 0 ? "Complete Order" : "Order Confirmed ✓")
            ),
            h.div.class("space-y-2").children(
              h.div.class("flex flex-wrap items-center justify-between gap-2").children(
                h.div.class(`flex flex-wrap items-center gap-1.5${ringFor("filter")}`).children(
                  h.span.class("mr-1 text-[11px] font-medium text-[#64748b]").children("Add-ons:"),
                  ...(["all", "pro", "security"] as const).map((tag) =>
                    h.button
                      .key(tag)
                      .attr("type", "button")
                      .on("click", ScoutMessage.CatalogPending({ tag }))
                      .class(
                        `cursor-pointer rounded-full px-3 py-1 text-[11px] font-medium capitalize transition ${
                          model.selectedTag === tag
                            ? "bg-[#0f172a] text-white"
                            : "bg-[#f1f5f9] text-[#475569] hover:bg-[#e2e8f0]"
                        }`
                      )
                      .children(tag)
                  ),
                  model.catalogError
                    ? h.span
                        .class("rounded-full bg-[#fef3c7] px-2 py-0.5 text-[10px] font-medium text-[#92400e]")
                        .children(model.catalogError)
                    : h.span.class("hidden").children()
                )
              ),
              h.div.class("grid gap-2 sm:grid-cols-3").children(
                ...(model.catalogItems.length === 0
                  ? [
                      h.div
                        .class("col-span-full rounded-lg border border-dashed border-[#cbd5e1] px-3 py-2 text-center text-xs text-[#64748b]")
                        .children("No add-ons loaded")
                    ]
                  : model.catalogItems.map((item) =>
                      h.div
                        .key(item.id)
                        .class("flex items-center justify-between rounded-lg border border-[#e2e8f0] bg-white px-3 py-2 text-xs")
                        .children(
                          h.span.class("truncate font-medium text-[#1e293b]").children(item.name),
                          h.span.class("ml-2 shrink-0 font-semibold text-[#4f46e5] tabular-nums").children(
                            formatDollars(item.priceCents)
                          )
                        )
                    ))
              )
            )
          )
        )
    )
