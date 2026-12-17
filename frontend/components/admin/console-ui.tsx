import Link from "next/link";
import type { ReactNode } from "react";
import { naira } from "@/lib/server/commerce-api";

/** Small shared pieces for the admin console pages (D-147). Server Components. */
export const card = "min-w-0 rounded-card border border-line-card bg-white/70 p-5";
export const input = "min-h-11 w-full rounded-button border border-line-card bg-white px-3 font-normal";
export const money = (kobo: number | string | null | undefined) => (kobo == null ? "—" : naira(Number(kobo)));
const time = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });
export const when = (iso: string | null | undefined) => (iso ? time.format(new Date(iso)) : "—");

export function PageTitle({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return <header className="mb-5"><h1 className="font-serif text-3xl font-bold text-forest-850">{children}</h1>{note && <p className="mt-1 text-sm text-ink-700">{note}</p>}</header>;
}

export function Stat({ label, value, alert = false }: { label: string; value: ReactNode; alert?: boolean }) {
  return <div className={`${card} ${alert ? "border-error/60" : ""}`}><p className="text-sm text-ink-700">{label}</p><p className={`mt-1 font-serif text-2xl font-bold ${alert ? "text-error" : "text-forest-850"}`}>{value}</p></div>;
}

export function ApiError({ message }: { message: string }) {
  return <p role="alert" className="rounded-button border border-error/50 bg-white p-3 text-sm text-error">{message}</p>;
}

export function OrderLink({ number }: { number: string }) {
  return <Link href={`/admin/orders/${number}`} className="font-mono font-semibold text-forest-850 underline underline-offset-4">{number}</Link>;
}
