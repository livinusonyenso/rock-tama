/**
 * Canonical delivery state names (D-150): Nigeria's 36 states and "FCT". The storefront's state picker sends
 * exactly these values (frontend/content/commerce.ts `deliveryStates`, kept identical; a unit test checks the
 * frontend file). Distributor coverage and pickup states are stored in the same form, so matching is exact.
 */
export const NIGERIAN_STATES = Object.freeze([
  "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta", "Ebonyi", "Edo",
  "Ekiti", "Enugu", "FCT", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos",
  "Nasarawa", "Niger", "Ogun", "Ondo", "Osun", "Oyo", "Plateau", "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara",
]);

const byKey = new Map(NIGERIAN_STATES.map((name) => [name.toLowerCase(), name]));
for (const alias of ["abuja", "fct abuja", "fct (abuja)", "abuja fct", "f.c.t", "f.c.t.", "federal capital territory"]) byKey.set(alias, "FCT");
byKey.set("nassarawa", "Nasarawa");
byKey.set("akwa-ibom", "Akwa Ibom");

/**
 * The canonical name for a Nigerian state written in any common way ("lagos", "Lagos State", "Abuja",
 * "FCT (Abuja)"), or null when it is not one. Other places are left to the caller.
 */
export function canonicalState(value) {
  if (typeof value !== "string") return null;
  const key = value.trim().replace(/\s+/g, " ").toLowerCase();
  return byKey.get(key) ?? byKey.get(key.replace(/ state$/, "")) ?? null;
}
