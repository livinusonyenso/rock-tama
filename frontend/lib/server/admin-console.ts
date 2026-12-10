import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import { currentAccount, type Account } from "@/lib/server/api";
import { commerceEnabled } from "@/lib/server/commerce-api";

/**
 * The live admin console (D-147): an approved Express account with the admin role, only when the commerce API
 * is enabled. The API checks the role again on every call; this decides which /admin pages to render.
 */
export const liveAdmin = cache(async (): Promise<Account | null> => {
  if (!commerceEnabled()) return null;
  const state = await currentAccount();
  return state.state === "signed-in" && state.account.role === "admin" && state.account.status === "approved" ? state.account : null;
});

/** For console-only pages: anyone else goes back to /admin (the D-128 demo, or its sign-in). */
export async function requireLiveAdmin(): Promise<Account> {
  const admin = await liveAdmin();
  if (!admin) redirect("/admin");
  return admin;
}
