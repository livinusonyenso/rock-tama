/**
 * Driver matching score (D-143). Pure and deterministic so it can be unit tested and explained.
 *
 * A driver is eligible only if they are online, below their active-order limit, have the capacity and a
 * suitable vehicle for the load, serve the delivery state (or list no states, meaning anywhere) and are within
 * maxDistanceKm of the pickup when both locations are known. Eligible drivers get a weighted score in [0, 1]
 * from distance to pickup, current workload, capacity fit, vehicle fit and explicit service-area match.
 * Weights come from the `matching` setting.
 */

const vehicleClass = { motorcycle: 1, tricycle: 2, van: 3, truck: 4 };
const speedKmH = { motorcycle: 30, tricycle: 22, van: 35, truck: 30 };

/** Smallest vehicle class that can reasonably carry this many load units. */
export function requiredVehicleClass(loadUnits) {
  if (loadUnits <= 6) return 1;
  if (loadUnits <= 40) return 2;
  if (loadUnits <= 200) return 3;
  return 4;
}

/** 1 = exactly the right vehicle; smaller scores for oversized vehicles; 0 = too small. */
export function vehicleFit(vehicleType, loadUnits) {
  const have = vehicleClass[vehicleType];
  const need = requiredVehicleClass(loadUnits);
  if (!have || have < need) return 0;
  return 1 - (have - need) * 0.2;
}

export function haversineKm(a, b) {
  if ([a?.lat, a?.lng, b?.lat, b?.lng].some((value) => value == null)) return null;
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const dLat = radians(b.lat - a.lat);
  const dLng = radians(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const sameState = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * driver: { userId, online, vehicleType, capacityUnits, maxActiveOrders, activeOrders, serviceStates, lat, lng }
 * order:  { loadUnits, deliveryState, pickup: {lat,lng}, destination: {lat,lng} }
 * Returns null when ineligible, else { userId, score, distanceKm, etaMinutes, reasons }.
 */
export function scoreDriver(driver, order, config) {
  const weights = config.weights;
  if (!driver.online || driver.activeOrders >= driver.maxActiveOrders) return null;
  if (driver.capacityUnits < order.loadUnits) return null;
  const vehicle = vehicleFit(driver.vehicleType, order.loadUnits);
  if (vehicle === 0) return null;
  const explicitArea = driver.serviceStates.some((entry) => sameState(entry, order.deliveryState));
  if (driver.serviceStates.length > 0 && !explicitArea) return null;

  const toPickup = haversineKm(driver, order.pickup);
  if (toPickup != null && toPickup > config.maxDistanceKm) return null;
  const pickupToDrop = haversineKm(order.pickup, order.destination);

  const parts = {
    distance: toPickup == null ? 0.5 : 1 - toPickup / config.maxDistanceKm,
    workload: 1 - driver.activeOrders / driver.maxActiveOrders,
    capacity: order.loadUnits / driver.capacityUnits,
    vehicle,
    serviceArea: explicitArea ? 1 : 0.5,
  };
  const totalWeight = Object.values(weights).reduce((sum, weight) => sum + weight, 0) || 1;
  const score = Object.entries(parts).reduce((sum, [name, value]) => sum + (weights[name] ?? 0) * value, 0) / totalWeight;
  const travelled = toPickup == null || pickupToDrop == null ? null : toPickup + pickupToDrop;
  return {
    userId: driver.userId,
    score: Math.round(score * 10_000) / 10_000,
    distanceKm: toPickup == null ? null : Math.round(toPickup * 10) / 10,
    etaMinutes: travelled == null ? null : Math.ceil((travelled / (speedKmH[driver.vehicleType] ?? 25)) * 60),
    reasons: parts,
  };
}

/** Eligible drivers, best first. Ties: nearer first, then lower user id for a stable order. */
export function rankDrivers(drivers, order, config) {
  return drivers
    .map((driver) => scoreDriver(driver, order, config))
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity) || a.userId.localeCompare(b.userId));
}
