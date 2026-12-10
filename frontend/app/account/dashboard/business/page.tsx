import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AccountUnavailable } from "@/components/account/AccountUnavailable";
import { DashboardPanel } from "@/components/account/DashboardPanel";
import styles from "@/components/account/dashboard.module.css";
import { ActionForm } from "@/components/ui/ActionForm";
import { routes } from "@/content/routes";
import { accountDashboardSession } from "@/lib/server/account-dashboard";
import { commerceCall, commerceEnabled, type DistributorProfile } from "@/lib/server/commerce-api";
import { saveBusinessProfile } from "../distributor-actions";

export const metadata: Metadata = { title: "Business profile" };

/**
 * Distributor business profile (D-145): pickup location, coverage, settlement account and order handling.
 * Can be completed while the application is pending; orders arrive only after approval.
 */
export default async function BusinessProfilePage() {
  const session = await accountDashboardSession();
  if (!session) return <AccountUnavailable embedded />;
  if (session.kind !== "distributor" || !commerceEnabled()) redirect(routes.accountDashboard.path);
  return (
    <DashboardPanel path={routes.accountDashboardBusiness.path}>
      <section aria-labelledby="business-heading" className="grid gap-4">
        <h1 id="business-heading" className="font-serif text-3xl font-bold text-forest-heading">Business profile</h1>
        {!session.account.canAccessDistributorFeatures && <p className={styles.notice}>Your application is pending review. You can complete this profile now; orders start after approval.</p>}
        <Suspense fallback={<p role="status">Loading profile…</p>}><ProfileForm /></Suspense>
      </section>
    </DashboardPanel>
  );
}

async function ProfileForm() {
  const result = await commerceCall<{ profile: DistributorProfile | null }>("/distributor/profile");
  if (!result.ok) return <p role="alert" className={styles.notice}>{result.error.message}</p>;
  const p = result.data.profile;
  const input = "min-h-11 w-full rounded-button border border-line-card bg-white px-3 font-normal";
  const label = "grid gap-1 text-sm font-semibold";
  return (
    <ActionForm action={saveBusinessProfile} submitLabel="Save profile" className={`${styles.card} grid gap-4 p-5`}>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-serif text-xl font-bold text-forest-heading">Pickup point</legend>
        <label className={`${label} sm:col-span-2`}>Business name<input name="businessName" required minLength={2} maxLength={150} defaultValue={p?.businessName ?? ""} className={input} /></label>
        <label className={`${label} sm:col-span-2`}>Pickup address<input name="pickupAddress" required minLength={5} maxLength={200} defaultValue={p?.pickupAddress ?? ""} className={input} /></label>
        <label className={label}>Pickup state<input name="pickupState" required minLength={2} maxLength={40} defaultValue={p?.pickupState ?? ""} className={input} /></label>
        <label className={label}>States you deliver to<input name="coverageStates" placeholder="e.g. Enugu, Anambra" defaultValue={p?.coverageStates.join(", ") ?? ""} aria-describedby="coverage-help" className={input} /></label>
        <p id="coverage-help" className="text-xs font-normal text-ink-700 sm:col-span-2">Separate states with commas. Your pickup state is always covered.</p>
        <label className={label}>Latitude (optional)<input name="pickupLat" type="number" step="0.000001" min={-90} max={90} defaultValue={p?.pickupLat ?? ""} className={input} /></label>
        <label className={label}>Longitude (optional)<input name="pickupLng" type="number" step="0.000001" min={-180} max={180} defaultValue={p?.pickupLng ?? ""} className={input} /></label>
        <p className="text-xs font-normal text-ink-700 sm:col-span-2">Coordinates let us match the nearest drivers to your pickup point.</p>
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-serif text-xl font-bold text-forest-heading">Settlement account</legend>
        <label className={label}>Bank<input name="settlementBank" maxLength={80} defaultValue={p?.settlementBank ?? ""} className={input} /></label>
        <label className={label}>Account name<input name="settlementAccountName" maxLength={120} defaultValue={p?.settlementAccountName ?? ""} className={input} /></label>
        <label className={label}>Account number (10 digits)<input name="settlementAccountNumber" inputMode="numeric" maxLength={10} defaultValue={p?.settlementAccountNumber ?? ""} aria-describedby="account-help" className={input} /></label>
        <p id="account-help" className="self-end text-xs font-normal text-ink-700">For security only the last four digits are shown. Leave it as shown to keep the saved number.</p>
      </fieldset>
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-serif text-xl font-bold text-forest-heading">Orders</legend>
        <label className="flex items-center gap-2 text-sm"><input name="acceptsOrders" type="checkbox" defaultChecked={p?.acceptsOrders ?? true} className="size-4 accent-forest-850" />Accepting new orders</label>
        <label className="flex items-center gap-2 text-sm"><input name="autoAccept" type="checkbox" defaultChecked={p?.autoAccept ?? true} className="size-4 accent-forest-850" />Accept paid orders automatically (otherwise accept each one yourself)</label>
      </fieldset>
    </ActionForm>
  );
}
