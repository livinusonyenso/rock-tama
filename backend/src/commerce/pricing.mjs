import { HttpError } from "../http.mjs";

const MAX_LINES = 20;
const MAX_QUANTITY = 10_000;

/** Merges duplicate product lines and checks shape. Prices are never read from the request. */
export function normaliseLines(lines) {
  if (!Array.isArray(lines) || lines.length === 0 || lines.length > MAX_LINES) {
    throw new HttpError(400, "invalid_input", `Send between 1 and ${MAX_LINES} order lines.`, { field: "lines" });
  }
  const merged = new Map();
  for (const line of lines) {
    const productId = line?.productId;
    const quantity = line?.quantity;
    if (typeof productId !== "string" || !/^[a-z0-9][a-z0-9-]{1,39}$/.test(productId) || !Number.isSafeInteger(quantity) || quantity < 1) {
      throw new HttpError(400, "invalid_input", "Each line needs a productId and a whole-number quantity of at least 1.", { field: "lines" });
    }
    merged.set(productId, (merged.get(productId) ?? 0) + quantity);
  }
  for (const [productId, quantity] of merged) {
    if (quantity > MAX_QUANTITY) throw new HttpError(400, "invalid_input", `At most ${MAX_QUANTITY} of one product per order.`, { field: "lines", productId });
  }
  return [...merged].map(([productId, quantity]) => ({ productId, quantity })).sort((a, b) => a.productId.localeCompare(b.productId));
}

/**
 * Prices normalised lines against catalogue rows ({ id, name, detail, price_kobo, load_units, active }).
 * Unknown, inactive or unpriced products are refused.
 */
export function priceLines(products, lines) {
  const byId = new Map(products.map((product) => [product.id, product]));
  const items = lines.map(({ productId, quantity }) => {
    const product = byId.get(productId);
    if (!product || !product.active || product.price_kobo == null) {
      throw new HttpError(422, "product_unavailable", "A product in this order is not available.", { productId });
    }
    return {
      productId, quantity, name: product.name, detail: product.detail,
      unitPriceKobo: product.price_kobo, lineKobo: product.price_kobo * quantity, loadUnits: product.load_units * quantity,
    };
  });
  return {
    items,
    subtotalKobo: items.reduce((sum, item) => sum + item.lineKobo, 0),
    loadUnits: items.reduce((sum, item) => sum + item.loadUnits, 0),
  };
}

/** Delivery fee from the delivery_fee setting: a per-state rule if present, else the default rule. */
export function deliveryFee(setting, deliveryState, loadUnits) {
  const key = String(deliveryState ?? "").trim().toLowerCase();
  const rule = Object.entries(setting?.byState ?? {}).find(([name]) => name.trim().toLowerCase() === key)?.[1] ?? setting ?? {};
  return Math.max(0, Math.round((rule.baseKobo ?? 0) + (rule.perLoadUnitKobo ?? 0) * loadUnits));
}

/** Platform commission on the product subtotal (never on the delivery fee), in basis points. */
export function commission(setting, subtotalKobo) {
  const basisPoints = setting?.percentBasisPoints ?? 0;
  return Math.floor((subtotalKobo * basisPoints) / 10_000);
}

export const naira = (kobo) => new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN" }).format(kobo / 100);
