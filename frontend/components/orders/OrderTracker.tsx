import type { CustomerOrder, OrderStatus } from "@/lib/server/commerce-api";

/** Delivery progress in the order the customer experiences it (D-143 lifecycle). */
const steps: { status: OrderStatus; label: string }[] = [
  { status: "received", label: "Order received" },
  { status: "paid", label: "Payment confirmed" },
  { status: "processing", label: "Processing" },
  { status: "awaiting_driver", label: "Awaiting driver" },
  { status: "driver_assigned", label: "Driver assigned" },
  { status: "picking_up", label: "Picking up" },
  { status: "out_for_delivery", label: "Out for delivery" },
  { status: "delivered", label: "Delivered" },
];

const timeFormat = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });

/** Server Component: an ordered list with the current step marked (all done once delivered); times come from the order's own timeline. */
export function OrderTracker({ order }: { order: CustomerOrder }) {
  if (order.status === "cancelled") {
    return (
      <p data-order-tracker="cancelled" className="rounded-card border border-error/40 bg-white p-4 text-ink-700">
        <strong className="text-error">Cancelled.</strong> {order.cancelReason ?? "This order was cancelled."}
      </p>
    );
  }
  // Delivered is the end of the journey: every step, including the last, is complete rather than "current".
  const current = order.status === "delivered" ? steps.length : steps.findIndex((step) => step.status === order.status);
  const reachedAt = new Map(order.timeline.map((event) => [event.to, event.at]));
  reachedAt.set("received", order.createdAt);
  return (
    <ol data-order-tracker={order.status} className="grid gap-0">
      {steps.map((step, index) => {
        const state = index < current ? "done" : index === current ? "current" : "upcoming";
        const at = reachedAt.get(step.status);
        return (
          <li key={step.status} data-step={step.status} data-state={state} aria-current={state === "current" ? "step" : undefined}
            className="relative flex gap-3 pb-5 last:pb-0">
            {index < steps.length - 1 && <span aria-hidden="true" className={`absolute top-6 left-[11px] h-[calc(100%-1rem)] w-0.5 ${index < current ? "bg-forest-850" : "bg-line-card"}`} />}
            <span aria-hidden="true" className={`relative grid size-6 shrink-0 place-items-center rounded-full border-2 text-xs font-bold ${
              state === "done" ? "border-forest-850 bg-forest-850 text-on-dark" : state === "current" ? "border-gold-700 bg-white text-gold-700" : "border-line-card bg-white text-ink-500"}`}>
              {state === "done" ? "✓" : index + 1}
            </span>
            <div className="min-w-0">
              <p className={state === "upcoming" ? "text-ink-500" : "font-semibold text-ink-900"}>
                {step.label}{state === "current" && <span className="sr-only"> (current step)</span>}
              </p>
              {at && state !== "upcoming" && <p className="text-sm text-ink-500"><time dateTime={at}>{timeFormat.format(new Date(at))}</time></p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
