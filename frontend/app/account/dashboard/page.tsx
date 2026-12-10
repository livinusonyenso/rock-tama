import { redirect } from "next/navigation";
import { AccountUnavailable } from "@/components/account/AccountUnavailable";
import { DashboardPanel } from "@/components/account/DashboardPanel";
import { DemoOverview } from "@/components/account/DemoDashboardPanels";
import { DistributorOverview } from "@/components/account/DistributorAccountPanels";
import { routes } from "@/content/routes";
import { accountDashboardSession } from "@/lib/server/account-dashboard";
import { DistributorWorkspace } from "@/components/account/DistributorWorkspace";
import { commerceEnabled } from "@/lib/server/commerce-api";

export default async function DashboardPage() {
  const session = await accountDashboardSession();
  if (session?.kind === "customer") redirect(routes.accountDashboardOverview.path);

  return (
    <DashboardPanel path={routes.accountDashboard.path}>
      {!session ? <AccountUnavailable embedded /> : session.kind === "demo"
        ? <DemoOverview email={session.email} />
        : <>
          <DistributorOverview account={session.account} tools={commerceEnabled()} />
          {commerceEnabled() && session.account.canAccessDistributorFeatures && <DistributorWorkspace />}
        </>}
    </DashboardPanel>
  );
}
