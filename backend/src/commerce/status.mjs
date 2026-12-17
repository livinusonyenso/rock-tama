/**
 * Order lifecycle (D-143). orders.status is the only progress field; every change goes through
 * transitionOrder(), which applies one of these edges atomically and records an order event.
 */
export const ORDER_STATUSES = [
  "received", "paid", "processing", "awaiting_driver", "driver_assigned", "picking_up", "out_for_delivery", "delivered", "cancelled",
];

const edges = {
  received: ["paid", "cancelled"],
  paid: ["processing", "cancelled"],
  processing: ["awaiting_driver", "cancelled"],
  awaiting_driver: ["driver_assigned", "cancelled"],
  // A driver may decline before pickup: the order goes back to the matching queue.
  driver_assigned: ["picking_up", "awaiting_driver", "cancelled"],
  picking_up: ["out_for_delivery"],
  out_for_delivery: ["delivered"],
  delivered: [],
  cancelled: [],
};

export const canTransition = (from, to) => edges[from]?.includes(to) ?? false;
export const sourcesOf = (to) => ORDER_STATUSES.filter((from) => edges[from].includes(to));

/** Orders a driver is working on; they count against the driver's max_active_orders. */
export const DRIVER_ACTIVE_STATUSES = ["driver_assigned", "picking_up", "out_for_delivery"];
/** Paid orders that can still be cancelled; stock is returned and a refund is flagged for review. */
export const CANCELLABLE_AFTER_PAYMENT = ["paid", "processing", "awaiting_driver", "driver_assigned"];

export const STATUS_LABELS = {
  received: "Received",
  paid: "Paid",
  processing: "Processing",
  awaiting_driver: "Awaiting driver",
  driver_assigned: "Driver assigned",
  picking_up: "Picking up",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
};

/** Driver availability shown to people: derived, never stored, so it cannot contradict the orders. */
export function driverAvailability(online, activeStatuses) {
  if (activeStatuses.some((status) => status === "picking_up" || status === "out_for_delivery")) return "on_delivery";
  if (activeStatuses.includes("driver_assigned")) return "assigned";
  return online ? "available" : "offline";
}
