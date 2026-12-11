import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { currentAccount, type Account } from "@/lib/server/api";
import { commerceCall, commerceEnabled, type AdminDashboard } from "@/lib/server/commerce-api";

/**
 * The live admin console (D-147): an approved Express account with the admin role, only when the commerce API
 * is enabled. The API checks the role again on every call; this decides which /admin pages to render.
 */
export const liveAdmin = cache(async (): Promise<Account | null> => {
  if (!commerceEnabled()) return null;
  const state = await currentAccount();
  return state.state === "signed-in" && state.account.role === "admin" && state.account.status === "approved" ? state.account : null;
});

/** For console pages: anyone else goes back to /admin, which sends them to sign in (or says the console is off). */
export async function requireLiveAdmin(): Promise<Account> {
  const admin = await liveAdmin();
  if (!admin) redirect("/admin");
  return admin;
}

/** Dashboard figures (D-148), fetched once per request: the dashboard and the sidebar badges share it. */
export const adminDashboard = cache(() => commerceCall<AdminDashboard>("/admin/dashboard"));
