import express from "express";
import { authCookieConfig } from "../auth/security.mjs";
import { errorHandler, originGuard } from "../http.mjs";
import { fail } from "../auth/access.mjs";
import { tokenSecret } from "../commerce/ids.mjs";
import { gatewayConfig } from "../payments/gateway.mjs";
import { accountRouter } from "./account.mjs";
import { adminRouter } from "./admin.mjs";
import { distributorRouter } from "./distributor.mjs";
import { driverRouter } from "./driver.mjs";
import { commerceGuards } from "./guards.mjs";
import { storefrontRouter } from "./storefront.mjs";
import { webhookRouter } from "./webhooks.mjs";

/**
 * Commerce API under /api/v1 (D-143). Same cookie, origin rules and error format as authentication.
 * env is read once for secrets and per request for the payment gateway, so keys can be rotated by restart.
 */
/** The storefront's public address for links in emails and payment callbacks. */
export function siteUrl(env, origin) {
  return (env.PUBLIC_SITE_URL ?? [...authCookieConfig(origin).origins][0]).replace(/\/$/, "");
}

export function createCommerceRouters({ db, origin, env = process.env }) {
  const cookie = authCookieConfig(origin);
  const context = {
    secret: tokenSecret(env),
    gateway: () => gatewayConfig(env),
    siteUrl: siteUrl(env, origin),
    brand: env.BRAND_NAME ?? "ROCK-TAMA Natural Spring Water",
  };
  const guards = commerceGuards({ db, cookie });

  const webhooks = express.Router();
  webhooks.use(webhookRouter({ db, context }));
  webhooks.use(errorHandler("Webhook"));

  const api = express.Router();
  api.use(originGuard(cookie.origins));
  api.use(storefrontRouter({ db, guards, context }));
  api.use("/me", accountRouter({ db, guards }));
  api.use("/distributor", distributorRouter({ db, guards }));
  api.use("/driver", driverRouter({ db, guards }));
  api.use("/admin", adminRouter({ db, guards, context }));
  api.use((_request, response) => fail(response, 404, "not_found", "Endpoint not found."));
  api.use(errorHandler("Commerce"));

  return { webhooks, api };
}
