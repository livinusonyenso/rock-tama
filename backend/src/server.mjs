import { readFileSync } from "node:fs";
import { createApp } from "./app.mjs";
import { pool } from "./db.mjs";
import { createShutdown } from "./shutdown.mjs";
import { parseTrustProxy } from "./trust-proxy.mjs";
import { startWorker } from "./worker.mjs";

const host = "0.0.0.0";
const port = Number(process.env.PORT || "4000");

if (!process.env.AUTH_ORIGIN) throw new Error("AUTH_ORIGIN is required");
const trustProxy = parseTrustProxy(process.env.TRUST_PROXY); // throws on unsafe values: fail closed
// D-163: on the server the secret comes from a Compose secret file, like DATABASE_URL_FILE.
if (process.env.COMMERCE_TOKEN_SECRET_FILE) {
  if (process.env.COMMERCE_TOKEN_SECRET) throw new Error("Set only one of COMMERCE_TOKEN_SECRET and COMMERCE_TOKEN_SECRET_FILE");
  process.env.COMMERCE_TOKEN_SECRET = readFileSync(process.env.COMMERCE_TOKEN_SECRET_FILE, "utf8").trim();
}
const commerce = Boolean(process.env.COMMERCE_TOKEN_SECRET);
if (!commerce) console.warn("COMMERCE_TOKEN_SECRET is not set: only health and authentication endpoints are served.");
const app = createApp({ db: pool, authOrigin: process.env.AUTH_ORIGIN, trustProxy, commerce });
// One worker per API process; jobs are safe to run concurrently (see src/worker.mjs).
const worker = commerce && process.env.WORKER_ENABLED !== "false" ? startWorker({ db: pool }) : null;

const server = app.listen(port, host);

server.once("listening", () => {
  console.log(
    `ROCK-TAMA API listening on ${host}:${server.address().port}`
  );
});

// once(): a second Ctrl+C or SIGTERM falls back to Node's default and stops immediately.
const shutdown = createShutdown({ server, pool });
process.once("SIGTERM", () => { worker?.stop(); shutdown("SIGTERM"); });
process.once("SIGINT", () => { worker?.stop(); shutdown("SIGINT"); });
