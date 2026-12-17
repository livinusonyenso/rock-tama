import { assignDriver, assignOutsideDriver } from "@/app/admin/console-actions";
import { card, input } from "@/components/admin/console-ui";
import { ActionForm } from "@/components/ui/ActionForm";
import type { DriverOption, DriverOptions, DriverProblem } from "@/lib/server/commerce-api";

const vehicle = (type: string | null) => (type ? type[0].toUpperCase() + type.slice(1) : "No vehicle");

function reason(problem: DriverProblem): string {
  switch (problem.code) {
    case "offline": return "Offline";
    case "busy": return `Busy (${problem.activeOrders}/${problem.maxActiveOrders} deliveries)`;
    case "capacity": return `Carries ${problem.capacityUnits} units; this order is ${problem.loadUnits}`;
    case "vehicle": return `${vehicle(problem.vehicleType)} too small for ${problem.loadUnits} units`;
    case "service_area": return `Doesn’t serve ${problem.deliveryState}`;
    case "too_far": return `${problem.distanceKm} km from pickup (limit ${problem.maxDistanceKm} km)`;
  }
}

function facts(d: DriverOption) {
  return [
    `${vehicle(d.vehicleType)} · ${d.capacityUnits} units`,
    d.distanceKm != null ? `${d.distanceKm} km to pickup` : null,
    d.etaMinutes != null ? `about ${d.etaMinutes} min to deliver` : null,
    `${d.activeOrders}/${d.maxActiveOrders} deliveries`,
    d.managedBy === "distributor" ? "distributor’s driver" : null,
  ].filter(Boolean).join(" · ");
}

/**
 * The admin's driver choice for an order waiting for a driver (D-151). Ranked by the API with the same rules as
 * automatic matching: drivers who can take it, then offline drivers the admin may assign after contacting them,
 * then everyone else with the reason they cannot. When nobody fits, the admin may assign anyway with a note
 * (every rule but the delivery limit is waived) or record an outside driver arranged by phone (D-154).
 */
export function DriverPicker({ options }: { options: DriverOptions }) {
  const { order, drivers } = options;
  const ready = drivers.filter((d) => d.eligible);
  const offline = drivers.filter((d) => !d.eligible && d.assignable);
  const unable = drivers.filter((d) => !d.assignable);
  const assign = assignDriver.bind(null, order.orderNumber);
  const row = (d: DriverOption, note?: string) => (
    <li key={d.id} data-driver-option={d.id} data-driver-state={d.eligible ? "eligible" : d.assignable ? "offline" : "unable"} className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="font-semibold">{d.name}</p>
        <p className="text-sm text-ink-700">{facts(d)}</p>
        {note && <p className="mt-1 text-sm font-semibold text-gold-800">{note}</p>}
      </div>
      <ActionForm action={assign} submitLabel={d.eligible ? "Assign" : "Assign (offline)"} pendingLabel="Assigning…" className="shrink-0">
        <input type="hidden" name="driverId" value={d.id} />
      </ActionForm>
    </li>
  );

  return (
    <section aria-labelledby="driver-picker-heading" data-driver-picker className={`${card} lg:col-span-2`}>
      <h3 id="driver-picker-heading" className="font-serif text-lg font-bold text-forest-850">Choose a driver</h3>
      <p className="mt-1 text-sm text-ink-700">{order.loadUnits} load units to {order.deliveryState}. Best match first.</p>
      {ready.length === 0 && offline.length === 0 && <p className="mt-3 text-sm font-semibold text-error">No driver can take this order right now. Assign one anyway from the list below, arrange an outside driver, or cancel the order.</p>}
      {ready.length > 0 && <ul aria-label="Drivers who can take this order" className="mt-2 divide-y divide-line-card">{ready.map((d) => row(d))}</ul>}
      {offline.length > 0 && (
        <>
          <h4 className="mt-4 text-sm font-semibold text-forest-850">Offline: contact the driver first</h4>
          <ul aria-label="Offline drivers you can assign after contacting them" className="divide-y divide-line-card">
            {offline.map((d) => row(d, d.phone ? `Offline: call ${d.phone} before assigning.` : "Offline: contact the driver before assigning."))}
          </ul>
        </>
      )}
      {unable.length > 0 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-sm font-semibold text-ink-700">Drivers who can’t take this order ({unable.length})</summary>
          <ul className="mt-1 divide-y divide-line-card text-sm text-ink-700">
            {unable.map((d) => (
              <li key={d.id} data-driver-option={d.id} data-driver-state="unable" className="py-2">
                <span className="font-semibold">{d.name}</span> · {facts(d)} · <span className="text-error">{d.problem ? reason(d.problem) : ""}</span>
                {d.overridable && (
                  <details data-override={d.id} className="mt-1">
                    <summary className="cursor-pointer font-semibold text-gold-800">Assign anyway…</summary>
                    <ActionForm action={assign} submitLabel="Assign anyway" pendingLabel="Assigning…" className="mt-2 grid gap-2">
                      <input type="hidden" name="driverId" value={d.id} />
                      <input type="hidden" name="override" value="yes" />
                      <label className="grid gap-1 font-semibold">Why (kept in the audit trail){d.phone && <span className="font-normal text-ink-700">Call {d.phone} first.</span>}
                        <input name="note" required minLength={3} maxLength={300} className={input} />
                      </label>
                    </ActionForm>
                  </details>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      <details data-outside-driver className="mt-4 border-t border-line-card pt-4">
        <summary className="cursor-pointer text-sm font-semibold text-forest-850">Arrange an outside driver</summary>
        <p className="mt-2 text-sm text-ink-700">For a driver you arranged by phone who has no account. The customer sees their name and phone; you record pickup and departure for them, and delivery needs the customer’s code, read back by the driver.</p>
        <ActionForm action={assignOutsideDriver.bind(null, order.orderNumber)} submitLabel="Save outside driver" pendingLabel="Saving…" className="mt-3 grid gap-2 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-semibold">Driver’s name<input name="name" required minLength={2} maxLength={100} autoComplete="off" className={input} /></label>
          <label className="grid gap-1 text-sm font-semibold">Driver’s phone<input name="phone" required type="tel" autoComplete="off" className={input} /></label>
          <label className="grid gap-1 text-sm font-semibold sm:col-span-2">Note (kept in the audit trail)<input name="note" required minLength={3} maxLength={300} className={input} /></label>
        </ActionForm>
      </details>
    </section>
  );
}
