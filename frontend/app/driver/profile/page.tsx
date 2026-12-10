import type { Metadata } from "next";
import Link from "next/link";
import { formatAddress, optionLabel, rows } from "@/components/account/AccountDashboardLayout";
import { AccountUnavailable } from "@/components/account/AccountUnavailable";
import { DashboardPanel } from "@/components/account/DashboardPanel";
import styles from "@/components/account/dashboard.module.css";
import { Icon } from "@/components/icons/Icon";
import { availabilities, vehicleTypes } from "@/content/accounts";
import { routes } from "@/content/routes";
import { driverDashboardAccount } from "@/lib/server/driver-dashboard";
import type { IconName } from "@/types/content";
import { Suspense } from "react";
import { ActionForm } from "@/components/ui/ActionForm";
import { commerceCall, commerceEnabled, type DriverProfile } from "@/lib/server/commerce-api";
import { saveVehicleProfile } from "../driver-actions";

export const metadata: Metadata = { title: "My driver profile" };

function ProfileDetails({ heading, icon, details }: { heading: string; icon: IconName; details: [string, string][] }) {
  return (
    <section className={`${styles.card} p-5 sm:p-6`}>
      <h2 className="flex items-center gap-3 font-serif text-2xl font-bold text-forest-heading">
        <Icon name={icon} className="size-5 shrink-0 text-gold-700" />{heading}
      </h2>
      <dl className="mt-4 grid gap-4 min-[30rem]:grid-cols-2">
        {details.map(([label, value]) => (
          <div key={label} className="min-w-0 border-t border-line-card pt-3">
            <dt className="text-sm text-ink-500">{label}</dt>
            <dd className="mt-1 font-semibold wrap-anywhere text-ink-900">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export default async function DriverProfilePage() {
  const account = await driverDashboardAccount();
  const path = routes.driverProfile.path;
  if (!account) return <DashboardPanel path={path}><AccountUnavailable embedded retryPath={path} /></DashboardPanel>;

  const { profile } = account;
  const id = profile.idType && profile.idLast4
    ? `${profile.idType === "nin" ? "NIN" : "Driver’s licence"} •••• ${profile.idLast4}`
    : null;

  return (
    <DashboardPanel path={path}>
      <section id="account-profile" aria-labelledby="profile-heading">
        <h1 id="profile-heading" className="font-serif text-4xl font-bold text-forest-heading">My profile</h1>
        <p className="mt-2 text-ink-700">
          Need to update your details?{" "}
          <Link href={routes.driverSupport.path} className="rounded-sm font-semibold text-gold-700 underline underline-offset-4 focus-ring">
            Contact support
          </Link>
          .
        </p>
        <div className="mt-5 grid gap-4">
          <ProfileDetails heading="Contact details" icon="user" details={[
            ["Name", account.name],
            ["Email", account.email],
            ["Phone", account.phone ?? "Not provided"],
            ["Home address", formatAddress(profile.address) ?? account.location ?? "Not provided"],
          ]} />
          <ProfileDetails heading="Vehicle and coverage" icon="truck" details={[
            ["Vehicle", optionLabel(vehicleTypes, account.vehicleType) ?? "Not provided"],
            ["Plate number", profile.plateNumber ?? "Not provided"],
            ["Operating area", profile.operatingArea ?? "Not provided"],
            ["Availability", optionLabel(availabilities, profile.availability) ?? "Not provided"],
          ]} />
          {(id || profile.licenceExpiry) && (
            <ProfileDetails heading="Identification" icon="clipboard-check" details={rows([
              ["ID on file", id],
              ["Licence expiry", profile.licenceExpiry],
            ])} />
          )}
          {commerceEnabled() && <Suspense fallback={<p role="status">Loading delivery settings…</p>}><DeliverySettings plate={profile.plateNumber ?? ""} area={profile.operatingArea ?? ""} /></Suspense>}
        </div>
      </section>
    </DashboardPanel>
  );
}

/** D-146: what the matching engine uses: capacity, service states and vehicle registration. */
async function DeliverySettings({ plate, area }: { plate: string; area: string }) {
  const result = await commerceCall<{ profile: DriverProfile | null }>("/driver/profile");
  if (!result.ok) return <p role="alert" className={styles.notice}>{result.error.message}</p>;
  const p = result.data.profile;
  const input = "min-h-11 w-full rounded-button border border-line-card bg-white px-3 font-normal";
  const label = "grid gap-1 text-sm font-semibold";
  return (
    <section aria-labelledby="delivery-settings" className={`${styles.card} p-5 sm:p-6`}>
      <h2 id="delivery-settings" className="flex items-center gap-3 font-serif text-2xl font-bold text-forest-heading"><Icon name="truck" className="size-5 shrink-0 text-gold-700" />Delivery settings</h2>
      <p className="mt-2 text-sm text-ink-700">{p ? "Used to match you with deliveries that fit your vehicle and area." : "Add these before going online: deliveries are only offered when they fit your vehicle and area."}</p>
      <ActionForm action={saveVehicleProfile} submitLabel="Save delivery settings" className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className={label}>Load capacity (units)<input name="capacityUnits" type="number" min={1} max={10000} step={1} required defaultValue={p?.capacityUnits ?? ""} className={input} /></label>
        <label className={label}>Plate number<input name="vehicleRegistration" maxLength={15} defaultValue={p?.vehicleRegistration ?? plate} className={input} /></label>
        <label className={`${label} sm:col-span-2`}>States you deliver in<input name="serviceStates" placeholder="e.g. Enugu, Anambra" defaultValue={p?.serviceStates.join(", ") ?? area} className={input} /></label>
        <label className={`${label} sm:col-span-2`}>Vehicle description (optional)<input name="vehicleDetails" maxLength={120} defaultValue={p?.vehicleDetails ?? ""} className={input} /></label>
      </ActionForm>
    </section>
  );
}
