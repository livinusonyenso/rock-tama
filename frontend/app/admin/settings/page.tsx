import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { saveProduct, saveSetting } from "@/app/admin/console-actions";
import { ConsoleLoading } from "@/components/admin/ConsoleLoading";
import { ConsoleShell } from "@/components/admin/ConsoleShell";
import { ApiError, card, input, PageTitle } from "@/components/admin/console-ui";
import { ActionForm } from "@/components/ui/ActionForm";
import { requireLiveAdmin } from "@/lib/server/admin-console";
import { commerceCall, type AdminProduct } from "@/lib/server/commerce-api";

export const metadata: Metadata = { title: "Settings · Admin", robots: { index: false, follow: false } };

const settingHelp: Record<string, string> = {
  delivery_fee: "Delivery fees, in kobo (₦1 = 100 kobo).",
  commission: "ROCK-TAMA's commission on product sales.",
  bank_transfer: "Account customers pay into by bank transfer. Shown to customers: check it carefully.",
  matching: "Driver matching weights and retry timing.",
  reservation: "How long unpaid orders hold stock.",
};

/** Platform configuration and catalogue prices (D-147). The API validates every value and audits each change. */
export default function AdminSettingsPage() {
  return <Suspense fallback={<ConsoleLoading current="/admin/settings" label="Loading settings" />}><Settings /></Suspense>;
}

async function Settings() {
  await connection(); // per request: never prerender an admin page (it would bake in the build's signed-out redirect)
  const admin = await requireLiveAdmin();
  const [settings, products] = await Promise.all([
    commerceCall<{ settings: Record<string, unknown>; payments: string }>("/admin/settings"),
    commerceCall<{ products: AdminProduct[] }>("/admin/products"),
  ]);
  return (
    <ConsoleShell current="/admin/settings" adminName={admin.name}>
      <PageTitle note="Changes apply to new orders immediately and are recorded in the audit log.">Settings</PageTitle>
      {settings.ok && <p data-payment-gateway={settings.data.payments} className={`${card} mb-5 text-sm`}>Card payments: <strong>{settings.data.payments === "paystack" ? "Paystack" : settings.data.payments === "test" ? "Test gateway (no real money)" : settings.data.payments}</strong>. Gateway keys are server environment settings and cannot be changed here.</p>}
      <section aria-labelledby="products-heading" className="mb-6">
        <h2 id="products-heading" className="mb-3 font-serif text-2xl font-bold text-forest-850">Products and prices</h2>
        {!products.ok ? <ApiError message={products.error.message} /> : (
          <ul className="grid gap-3 lg:grid-cols-2">
            {products.data.products.map((p) => (
              <li key={p.id} data-product={p.id} className={card}>
                <p className="font-semibold">{p.name} <span className="font-normal text-ink-700">({p.detail})</span></p>
                <ActionForm action={saveProduct.bind(null, p)} submitLabel="Save" className="mt-3 flex flex-wrap items-end gap-3">
                  <label className="grid gap-1 text-sm font-semibold">Price (₦)<input name="price" inputMode="decimal" defaultValue={p.price_kobo == null ? "" : (p.price_kobo / 100).toFixed(2)} placeholder="Not priced" className={`${input} w-40`} /></label>
                  <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={p.active} className="size-4 accent-forest-850" />On sale</label>
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="config-heading">
        <h2 id="config-heading" className="mb-3 font-serif text-2xl font-bold text-forest-850">Configuration</h2>
        {!settings.ok ? <ApiError message={settings.error.message} /> : (
          <ul className="grid gap-4">
            {Object.entries(settings.data.settings).map(([key, value]) => (
              <li key={key} data-setting={key} className={card}>
                <h3 className="font-mono font-semibold">{key}</h3>
                {settingHelp[key] && <p className="text-sm text-ink-700">{settingHelp[key]}</p>}
                <ActionForm action={saveSetting.bind(null, key)} submitLabel="Save" className="mt-3 grid gap-2">
                  <label className="sr-only" htmlFor={`setting-${key}`}>{key} (JSON)</label>
                  <textarea id={`setting-${key}`} name="value" rows={Math.min(14, JSON.stringify(value, null, 2).split("\n").length + 1)} defaultValue={JSON.stringify(value, null, 2)} spellCheck={false} className="w-full rounded-button border border-line-card bg-white p-3 font-mono text-xs" />
                </ActionForm>
              </li>
            ))}
          </ul>
        )}
      </section>
    </ConsoleShell>
  );
}
