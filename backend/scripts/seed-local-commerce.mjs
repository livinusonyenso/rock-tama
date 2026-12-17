// Local development only (D-144): gives the approved demo distributor a business profile and stock, and the
// approved demo driver a vehicle profile, online in Enugu. Also sets up the regional demo distributors (D-150). Uses the real API over HTTP as those accounts, so
// every rule (validation, approval, tenant scoping) applies. Run seed-local-demo-accounts.mjs --approve first.
//
//   node backend/scripts/seed-local-commerce.mjs [--api http://127.0.0.1:4000] [--origin http://localhost:3000]
//
// Refuses any API that is not on this machine.
import { parseArgs } from "node:util";
import { regionalDemoDistributors } from "./local-demo-distributors.mjs";
import { regionalDemoDrivers } from "./local-demo-drivers.mjs";

const { values } = parseArgs({ options: { api: { type: "string", default: "http://127.0.0.1:4000" }, origin: { type: "string", default: "http://localhost:3000" } } });
const api = new URL(values.api);
if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(api.hostname)) {
  console.error(`Refusing to seed ${api.origin}: this script is for a local API only.`);
  process.exit(1);
}
const password = "RockTama-Local-Demo-Only!";

async function call(cookie, method, path, body) {
  const response = await fetch(new URL(`/api/v1${path}`, api), {
    method,
    headers: { origin: values.origin, accept: "application/json", ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${method} ${path} → ${response.status} ${payload.error?.code ?? ""} ${payload.error?.message ?? ""}`);
  return { payload, response };
}

async function signIn(email) {
  const { response } = await call(null, "POST", "/auth/login", { email, password });
  const cookie = response.headers.getSetCookie().map((value) => value.split(";", 1)[0]).find((value) => value.includes("rocktama_session"));
  if (!cookie) throw new Error(`No session cookie for ${email}`);
  return cookie;
}

const distributor = await signIn("distributor.demo@example.test");
await call(distributor, "PUT", "/distributor/profile", {
  businessName: "Demo Water Supply", pickupAddress: "1 Demo Test Street, Enugu", pickupState: "Enugu",
  pickupLat: 6.4584, pickupLng: 7.5464, coverageStates: ["Enugu", "Anambra", "Lagos"], acceptsOrders: true, autoAccept: true,
});
for (const productId of ["750-single", "750-pack12", "1500-single", "1500-carton"]) {
  await call(distributor, "PUT", `/distributor/stock/${productId}`, { onHand: 500, lowStockThreshold: 20, minOrderQty: 1, available: true });
}
console.log("Distributor: profile (Enugu, covers Enugu/Anambra/Lagos) and 500 of each product.");

// D-150: regional demo distributors (accounts from seed-local-demo-accounts.mjs --approve).
for (const regional of regionalDemoDistributors) {
  const cookie = await signIn(regional.email);
  await call(cookie, "PUT", "/distributor/profile", {
    businessName: regional.company, pickupAddress: regional.pickupAddress, pickupState: regional.state,
    pickupLat: regional.pickupLat, pickupLng: regional.pickupLng, coverageStates: regional.coverageStates, acceptsOrders: true, autoAccept: true,
  });
  for (const productId of ["750-single", "750-pack12", "1500-single", "1500-carton"]) {
    await call(cookie, "PUT", `/distributor/stock/${productId}`, { onHand: 500, lowStockThreshold: 20, minOrderQty: 1, available: true });
  }
  console.log(`Distributor: ${regional.company} (${regional.state}, covers ${regional.coverageStates.join("/")}) and 500 of each product.`);
}

const driver = await signIn("driver.demo@example.test");
await call(driver, "PUT", "/driver/profile", { vehicleDetails: "White van (demo)", vehicleRegistration: "DEM0001", capacityUnits: 200, serviceStates: ["Enugu", "Anambra", "Lagos"] });
await call(driver, "POST", "/driver/availability", { online: true, lat: 6.45, lng: 7.5 });
console.log("Driver: van, 200 units, online near Enugu.");

// D-151: regional demo drivers (accounts from seed-local-demo-accounts.mjs --approve). One is left offline so the
// admin picker shows the "offline: contact the driver" case.
for (const demo of regionalDemoDrivers) {
  const cookie = await signIn(demo.email);
  await call(cookie, "PUT", "/driver/profile", { vehicleDetails: `${demo.vehicleType} (demo)`, vehicleRegistration: demo.plate, capacityUnits: demo.capacityUnits, serviceStates: demo.serviceStates });
  // Records the location either way; only going online starts matching, so the offline driver is never auto-assigned.
  await call(cookie, "POST", "/driver/availability", { online: demo.online, lat: demo.lat, lng: demo.lng });
  console.log(`Driver: ${demo.name} (${demo.vehicleType}, ${demo.capacityUnits} units, ${demo.serviceStates.join("/")}) ${demo.online ? "online" : "offline"}.`);
}
