import express from "express";
import { createAuthRouter } from "./auth/router.mjs";
import "./commerce/db.mjs";
import { createCommerceRouters, siteUrl } from "./routes/commerce.mjs";

/**
 * commerce: mount the commerce API (D-143). Defaults to on when COMMERCE_TOKEN_SECRET is set, so the
 * authentication-only setups and tests keep working unchanged.
 */
export function createApp({ db, authOrigin, trustProxy = false, env = process.env, commerce = Boolean(env.COMMERCE_TOKEN_SECRET) } = {}) {
  const app = express();

  app.disable("x-powered-by");
  // Who may set X-Forwarded-For (D-133). false: request.ip is the TCP peer. See src/trust-proxy.mjs.
  app.set("trust proxy", trustProxy);

  app.get("/health", (_request, response) => {
    response.status(200).json({ status: "ok" });
  });

  app.get("/health/ready", async (_request, response) => {
    if (!db) {
      return response.status(503).json({
        status: "not_ready",
      });
    }

    try {
      await db.query("SELECT 1 AS ready");

      return response.status(200).json({
        status: "ok",
        database: "ready",
      });
    } catch {
      return response.status(503).json({
        status: "not_ready",
      });
    }
  });

  if (authOrigin !== undefined) {
    if (!db) throw new Error("Authentication requires a database");
    // D-157: welcome emails go through the commerce outbox, whose worker only runs with commerce on.
    const welcome = commerce ? { siteUrl: siteUrl(env, authOrigin) } : null;
    app.use("/api/v1/auth", createAuthRouter({ db, origin: authOrigin, welcome }));
    if (commerce) {
      const { webhooks, api } = createCommerceRouters({ db, origin: authOrigin, env });
      app.use("/api/v1/payments", webhooks);
      app.use("/api/v1", api);
    }
  }

  return app;
}

export default createApp();
