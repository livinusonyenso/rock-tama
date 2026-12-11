import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { ConsoleLoading } from "@/components/admin/ConsoleLoading";
import { ConsoleShell } from "@/components/admin/ConsoleShell";
import { ApiError, card, OrderLink, PageTitle, when } from "@/components/admin/console-ui";
import { requireLiveAdmin } from "@/lib/server/admin-console";
import { commerceCall, type Logistics } from "@/lib/server/commerce-api";

export const metadata: Metadata = { title: "Logistics · Admin", robots: { index: false, follow: false } };
const label = { offline: "Offline", available: "Available", assigned: "Assigned", on_delivery: "On delivery" } as const;

/** Drivers, deliveries in progress and the no-driver queue (D-147). Assignment happens on the order page. */
export default function AdminLogisticsPage() {
  return <Suspense fallback={<ConsoleLoading current="/admin/logistics" label="Loading logistics" />}><Body /></Suspense>;
}

async function Body() {
  await connection(); // per request: never prerender an admin page (it would bake in the build's signed-out redirect)
  const admin = await requireLiveAdmin();
  const result = await commerceCall<Logistics>("/admin/logistics");
  return (
    <ConsoleShell current="/admin/logistics" adminName={admin.name}>
      <PageTitle note="Matching runs automatically; queued orders are retried with back-off. Open an order to assign a driver by hand.">Logistics</PageTitle>
      {!result.ok ? <ApiError message={result.error.message} /> : (
        <div className="grid gap-5">
          <section aria-labelledby="queue-heading" className={card}>
            <h2 id="queue-heading" className="font-serif text-xl font-bold text-forest-850">Waiting for a driver ({result.data.queue.length})</h2>
            {result.data.queue.length === 0 ? <p className="mt-2 text-sm">None.</p> : (
              <ul data-logistics-queue className="mt-2 divide-y divide-line-card text-sm">{result.data.queue.map((q) => <li key={q.orderNumber} className="flex flex-wrap justify-between gap-2 py-2"><OrderLink number={q.orderNumber} /><span>{q.deliveryState} · since {when(q.createdAt)} · {q.matchAttempts} attempts · next {when(q.nextMatchAt)}</span></li>)}</ul>
            )}
          </section>
          <section aria-labelledby="active-heading" className={card}>
            <h2 id="active-heading" className="font-serif text-xl font-bold text-forest-850">In progress ({result.data.active.length})</h2>
            {result.data.active.length === 0 ? <p className="mt-2 text-sm">None.</p> : (
              <ul className="mt-2 divide-y divide-line-card text-sm">{result.data.active.map((a) => <li key={a.orderNumber} className="flex flex-wrap justify-between gap-2 py-2"><OrderLink number={a.orderNumber} /><span>{a.statusLabel} · {a.driverName} · {a.deliveryCity} · assigned {when(a.assignedAt)}</span></li>)}</ul>
            )}
          </section>
          <section aria-labelledby="drivers-heading" className={`${card} overflow-x-auto`}>
            <h2 id="drivers-heading" className="font-serif text-xl font-bold text-forest-850">Drivers ({result.data.drivers.length})</h2>
            <table data-logistics-drivers className="mt-2 w-full min-w-[40rem] text-left text-sm">
              <thead><tr><th className="py-1">Name</th><th>Status</th><th>Vehicle</th><th>Capacity</th><th>Delivered</th><th>Last location</th></tr></thead>
              <tbody className="divide-y divide-line-card">{result.data.drivers.map((d) => <tr key={d.id}><td className="py-1.5">{d.name}{d.accountStatus !== "approved" && <span className="ml-1 text-xs text-error">({d.accountStatus})</span>}</td><td>{label[d.availability]}</td><td>{d.vehicleType ?? "—"}</td><td>{d.capacityUnits}</td><td>{d.delivered}</td><td>{d.location ? when(d.location.at) : "—"}</td></tr>)}</tbody>
            </table>
          </section>
        </div>
      )}
    </ConsoleShell>
  );
}
