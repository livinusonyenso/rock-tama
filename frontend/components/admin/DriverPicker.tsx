import { assignDriver } from "@/app/admin/console-actions";
import { card } from "@/components/admin/console-ui";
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
 * then everyone else with the reason they cannot.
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
      {ready.length === 0 && offline.length === 0 && <p className="mt-3 text-sm font-semibold text-error">No driver can take this order right now. See the reasons below, or cancel the order.</p>}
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
            {unable.map((d) => <li key={d.id} data-driver-option={d.id} data-driver-state="unable" className="py-2"><span className="font-semibold">{d.name}</span> · {facts(d)} · <span className="text-error">{d.problem ? reason(d.problem) : ""}</span></li>)}
          </ul>
        </details>
      )}
    </section>
  );
}
