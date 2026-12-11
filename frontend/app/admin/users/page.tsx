import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { connection } from "next/server";
import { setUserStatus } from "@/app/admin/console-actions";
import { AdminLoading } from "@/components/admin/AdminLoading";
import { AdminShell } from "@/components/admin/AdminShell";
import { ApiError, card, input, PageTitle, when } from "@/components/admin/console-ui";
import { ActionForm } from "@/components/ui/ActionForm";
import { requireLiveAdmin } from "@/lib/server/admin-console";
import { commerceCall, type AdminUser, type Paged } from "@/lib/server/commerce-api";

export const metadata: Metadata = { title: "Users · Admin", robots: { index: false, follow: false } };
type Props = { searchParams: Promise<{ role?: string; status?: string; q?: string }> };
const roles = ["", "customer", "distributor", "driver", "admin"];
const statuses = ["", "pending", "approved", "suspended", "rejected"];
const roleLabels: Record<string, string> = { customer: "Customers", distributor: "Wholesalers", driver: "Drivers", admin: "Admins" };

/** Users by role (customers, wholesalers, drivers, admins) and status; approve distributors and drivers, suspend or reject with a reason (D-147). */
export default function AdminUsersPage({ searchParams }: Props) {
  return <Suspense fallback={<AdminLoading current="/admin/users" label="Loading users" />}><Users searchParams={searchParams} /></Suspense>;
}

async function Users({ searchParams }: Props) {
  await connection(); // per request: never prerender an admin page (it would bake in the build's signed-out redirect)
  const admin = await requireLiveAdmin();
  const { role = "", status = "", q = "" } = await searchParams;
  const query = new URLSearchParams({ pageSize: "50" });
  if (roles.includes(role) && role) query.set("role", role);
  if (statuses.includes(status) && status) query.set("status", status);
  if (q) query.set("q", q.slice(0, 80));
  const result = await commerceCall<Paged<AdminUser>>(`/admin/users?${query}`);
  const chip = (key: "role" | "status", value: string) => {
    const next = new URLSearchParams({ ...(role && { role }), ...(status && { status }), ...(q && { q }), [key]: value });
    if (!value) next.delete(key);
    const active = (key === "role" ? role : status) === value;
    return <Link key={key + value} href={`/admin/users?${next}`} aria-current={active ? "page" : undefined} className="rounded-full border border-line-card px-3 py-2 capitalize aria-[current=page]:bg-forest-850 aria-[current=page]:text-on-dark">{key === "role" && value ? roleLabels[value] : value || `All ${key === "role" ? "users" : "statuses"}`}</Link>;
  };
  return (
    <AdminShell current={role && roles.includes(role) ? `/admin/users?role=${role}` : "/admin/users"} adminName={admin.name}>
      <PageTitle note="Approval lets distributors receive orders and drivers receive deliveries. Admins are created only by an operator script.">{role ? roleLabels[role] ?? "Users" : "Users"}</PageTitle>
      <form className={`${card} mb-3 flex flex-wrap items-end gap-3`} role="search" aria-label="Find an account">
        {role && <input type="hidden" name="role" value={role} />}{status && <input type="hidden" name="status" value={status} />}
        <label className="grid min-w-60 flex-1 gap-1 text-sm font-semibold">Name, email, company, phone or account ID<input name="q" defaultValue={q} maxLength={80} className={input} /></label>
        <button className="min-h-11 rounded-button bg-forest-850 px-5 font-semibold text-on-dark focus-ring">Search</button>
      </form>
      <nav aria-label="Filter accounts" className="mb-4 flex flex-wrap gap-2 text-sm">{roles.map((r) => chip("role", r))}<span aria-hidden="true" className="px-1 text-ink-500">|</span>{statuses.map((s) => chip("status", s))}</nav>
      {!result.ok ? <ApiError message={result.error.message} /> : result.data.items.length === 0 ? <p className={card}>No accounts.</p> : (
        <ul data-admin-users className="grid gap-3">
          {result.data.items.map((u) => (
            <li key={u.id} data-user={u.email} data-user-status={u.status} className={`${card} grid gap-3 lg:grid-cols-[1fr_auto]`}>
              <div className="text-sm">
                <p className="font-semibold">{u.name}{u.company ? ` · ${u.company}` : ""} <span className="ml-1 rounded-full bg-cream-200 px-2 py-0.5 text-xs capitalize">{u.role === "distributor" ? "wholesaler" : u.role}</span> <span className={`ml-1 rounded-full px-2 py-0.5 text-xs ${u.status === "approved" ? "bg-forest-850 text-on-dark" : u.status === "pending" ? "bg-gold-500/30" : "bg-error/15 text-error"}`}>{u.status}</span></p>
                <p className="break-all text-ink-700">{u.email}{u.phone ? ` · ${u.phone}` : ""}{u.location ? ` · ${u.location}` : ""}</p>
                <p className="text-xs text-ink-500">Joined {when(u.createdAt)} · <span className="font-mono">{u.id}</span></p>
              </div>
              {u.role !== "admin" && u.id !== admin.id && (
                <ActionForm action={setUserStatus.bind(null, u.id)} submitLabel="Update" className="flex flex-wrap items-end gap-2">
                  <label className="grid gap-1 text-xs font-semibold">Status<select name="status" defaultValue={u.status === "approved" ? "suspended" : "approved"} className={`${input} w-36`}><option value="approved">Approve</option><option value="suspended">Suspend</option><option value="rejected">Reject</option></select></label>
                  <label className="grid gap-1 text-xs font-semibold">Reason (not needed to approve)<input name="reason" maxLength={300} className={`${input} w-56`} /></label>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      )}
    </AdminShell>
  );
}
