import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AdminDashboard } from "@/components/admin/AdminDashboard";
import { AdminLoading, AdminSpinner } from "@/components/admin/AdminLoading";
import { AdminShell } from "@/components/admin/AdminShell";
import { Logo } from "@/components/brand/Logo";
import { adminCopy } from "@/content/admin";
import { liveAdmin } from "@/lib/server/admin-console";
import { commerceEnabled } from "@/lib/server/commerce-api";

export const metadata: Metadata = { title: "Admin dashboard", robots: { index: false, follow: false } };

/**
 * /admin (D-148): the one admin dashboard, live data from the order API for an approved admin account. Anyone
 * else signs in at /account/login. Without the order API it says so; it never shows invented figures.
 */
export default function AdminPage() {
  if (!commerceEnabled()) return <Unavailable />;
  return (
    <Suspense fallback={<AdminLoading current="/admin" label="Loading dashboard" />}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  await connection(); // per request: never prerender an admin page (it would bake in the build's signed-out redirect)
  const admin = await liveAdmin();
  if (!admin) redirect("/account/login");
  return (
    <AdminShell current="/admin" adminName={admin.name}>
      <Suspense fallback={<div className="grid min-h-80 place-items-center"><AdminSpinner label="Loading figures" /></div>}>
        <AdminDashboard />
      </Suspense>
    </AdminShell>
  );
}

function Unavailable() {
  return (
    <main id="main" data-admin-unavailable className="grid min-h-screen place-items-center bg-forest-950 px-4 text-on-dark">
      <div className="max-w-md text-center">
        <Logo variant="footer" className="mx-auto h-20" eager />
        <h1 className="mt-6 font-serif text-3xl font-bold">Admin console unavailable</h1>
        <p className="mt-3 text-on-dark/85">{adminCopy.unavailable}</p>
      </div>
    </main>
  );
}
