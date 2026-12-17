import Link from "next/link";
import styles from "@/components/account/dashboard.module.css";
import { ActionForm } from "@/components/ui/ActionForm";
import { routes } from "@/content/routes";
import { setAvailability } from "@/app/driver/driver-actions";
import { commerceCall, naira, type DriverAvailability, type DriverDashboard, type DriverOrderSummary, type Paged } from "@/lib/server/commerce-api";
import { LocationFields } from "./LocationFields";

const availabilityLabel: Record<DriverAvailability, string> = { offline: "Offline", available: "Available", assigned: "Assigned", on_delivery: "On delivery" };
const time = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });

/** Server Component: a driver's deliveries as links to their detail pages. */
export function DriverDeliveryRows({ orders }: { orders: DriverOrderSummary[] }) {
  return (
    <ul data-driver-orders className="divide-y divide-line-card">
      {orders.map((order) => (
        <li key={order.orderNumber} className="py-3 text-sm">
          <Link href={`${routes.driverDeliveries.path}/${order.orderNumber}`} className="focus-ring grid gap-1 rounded-button sm:grid-cols-[1fr_auto]">
            <span><span className="font-mono font-semibold text-forest-heading underline underline-offset-4">{order.orderNumber}</span> · <span data-status={order.status}>{order.statusLabel}</span></span>
            <span className="text-ink-700">{order.deliveredAt ? `Delivered ${time.format(new Date(order.deliveredAt))}` : order.assignedAt ? `Assigned ${time.format(new Date(order.assignedAt))}` : ""}</span>
            <span className="text-ink-700 sm:col-span-2">From {order.pickup.name} → {order.destination.city}, {order.destination.state}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Live driver tools on the overview (D-146): availability, today's numbers and active deliveries from the API. */
export async function DriverWorkspace() {
  const [dashboard, active] = await Promise.all([
    commerceCall<DriverDashboard>("/driver/dashboard"),
    commerceCall<Paged<DriverOrderSummary>>("/driver/orders?scope=active&pageSize=20"),
  ]);
  if (!dashboard.ok && dashboard.error.code === "profile_required") {
    return (
      <section data-driver-profile-required className={`${styles.card} p-5 sm:p-6`}>
        <h2 className="font-serif text-2xl font-bold text-forest-heading">Add your vehicle details</h2>
        <p className="mt-2 text-ink-700">Tell us how much your vehicle carries and which states you serve before you go online.</p>
        <Link href={routes.driverProfile.path} className="mt-4 inline-flex min-h-11 items-center font-semibold text-gold-700 underline underline-offset-4">Add vehicle details</Link>
      </section>
    );
  }
  if (!dashboard.ok) return <p role="alert" className={styles.notice}>{dashboard.error.message}</p>;
  const { profile, deliveries, earnings } = dashboard.data;
  const stats = [
    ["Active deliveries", deliveries.active],
    ["Delivered today", deliveries.deliveredToday],
    ["Delivered in total", deliveries.delivered],
    ["Delivery fees on your completed orders", naira(Number(earnings.deliveryFeesKobo))],
  ] as const;

  return (
    <div data-driver-workspace className="grid gap-5">
      <section aria-labelledby="availability-heading" data-online={String(profile.online)} className={`${styles.card} grid gap-3 p-5 sm:p-6`}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="availability-heading" className="font-serif text-2xl font-bold text-forest-heading">Availability</h2>
          <span data-availability={profile.availability} className={profile.online ? styles.greenStatus : styles.goldStatus}>{availabilityLabel[profile.availability]}</span>
        </div>
        <p className="text-ink-700">
          {profile.online ? "You are receiving delivery offers. Go offline when you stop for the day." : "Go online to receive deliveries that match your vehicle and service states."}
          {" "}Assigned and On delivery are set automatically from your active orders.
        </p>
        <ActionForm action={setAvailability.bind(null, !profile.online)} submitLabel={profile.online ? "Go offline" : "Go online"} pendingLabel="Updating…" className="grid gap-3">
          {!profile.online && <LocationFields purpose="helps match nearby pickups" />}
        </ActionForm>
      </section>

      <section aria-label="Delivery numbers" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label} className={`${styles.card} p-4`}>
            <p className="text-sm text-ink-700">{label}</p>
            <p className="mt-1 font-serif text-2xl font-bold text-forest-heading">{value}</p>
          </div>
        ))}
      </section>
      {!earnings.payRuleConfigured && <p className="text-xs text-ink-700">Driver pay rules are not configured yet; the fee figure is what customers paid for delivery, not your pay.</p>}

      <section aria-labelledby="active-heading" className={`${styles.card} p-5 sm:p-6`}>
        <h2 id="active-heading" className="font-serif text-2xl font-bold text-forest-heading">Active deliveries</h2>
        {!active.ok ? <p role="alert" className={styles.notice}>{active.error.message}</p>
          : active.data.items.length ? <DriverDeliveryRows orders={active.data.items} />
          : <p data-deliveries-empty className="mt-2 text-ink-700">No active deliveries.</p>}
      </section>
    </div>
  );
}
