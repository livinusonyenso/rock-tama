import { HttpError } from "./http.mjs";
import { canonicalState } from "./nigerian-states.mjs";

/**
 * Small input validators. Each returns the normalised value or throws a 400 naming the field.
 * `optional: true` returns undefined for undefined and null for null, so PATCH bodies can clear values.
 */
const invalid = (field, message) => new HttpError(400, "invalid_input", message ?? `Provide a valid ${field}.`, { field });
const controlCharacters = /[\p{Cc}\p{Cs}]/u;
const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function absent(value, optional) {
  return optional && (value === undefined || value === null);
}

export function object(value, field = "body") {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid(field, `Send ${field} as a JSON object.`);
  return value;
}

/** Rejects unknown keys so typos and mass-assignment attempts fail loudly. */
export function onlyKeys(body, keys) {
  const extra = Object.keys(object(body)).filter((key) => !keys.includes(key));
  if (extra.length) throw invalid(extra[0], `Unknown field: ${extra[0]}.`);
  return body;
}

export function text(value, field, { min = 1, max = 200, pattern, optional = false } = {}) {
  if (absent(value, optional)) return value;
  if (typeof value !== "string") throw invalid(field);
  const trimmed = value.trim().replace(/\s+/g, " ");
  const length = [...trimmed].length;
  if (length < min || length > max || controlCharacters.test(trimmed) || (pattern && !pattern.test(trimmed))) throw invalid(field);
  return trimmed;
}

export function integer(value, field, { min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER, optional = false } = {}) {
  if (absent(value, optional)) return value;
  if (!Number.isSafeInteger(value) || value < min || value > max) throw invalid(field);
  return value;
}

export function number(value, field, { min = -Infinity, max = Infinity, optional = false } = {}) {
  if (absent(value, optional)) return value;
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw invalid(field);
  return value;
}

export function boolean(value, field, { optional = false } = {}) {
  if (absent(value, optional)) return value;
  if (typeof value !== "boolean") throw invalid(field);
  return value;
}

export function oneOf(value, field, allowed, { optional = false } = {}) {
  if (absent(value, optional)) return value;
  if (!allowed.includes(value)) throw invalid(field, `${field} must be one of: ${allowed.join(", ")}.`);
  return value;
}

export function uuid(value, field) {
  if (typeof value !== "string" || !uuidPattern.test(value)) throw invalid(field);
  return value;
}

export function email(value, field = "email") {
  if (typeof value !== "string") throw invalid(field);
  const normalised = value.trim().toLowerCase();
  if (normalised.length > 254 || !emailPattern.test(normalised)) throw invalid(field);
  return normalised;
}

export function phone(value, field = "phone", { optional = false } = {}) {
  if (absent(value, optional)) return value;
  return text(value, field, { min: 7, max: 20, pattern: /^\+?[0-9 ()-]{7,20}$/ });
}

/** Nigerian state names, stored as given with normalised spacing. Compared case-insensitively. */
/** A state or region. Nigerian states are stored by their canonical name ("Lagos State" → "Lagos", "Abuja" → "FCT"). */
export function state(value, field = "state", { optional = false } = {}) {
  const canonical = canonicalState(value);
  if (canonical) return canonical;
  return text(value, field, { min: 2, max: 40, pattern: /^[\p{L} .'-]+$/u, optional });
}

export function states(value, field) {
  if (!Array.isArray(value) || value.length > 37) throw invalid(field);
  return [...new Set(value.map((entry) => state(entry, field)))];
}

export function coordinates(body, latKey = "lat", lngKey = "lng") {
  const lat = number(body[latKey], latKey, { min: -90, max: 90, optional: true });
  const lng = number(body[lngKey], lngKey, { min: -180, max: 180, optional: true });
  if ((lat == null) !== (lng == null)) throw invalid(latKey, "Send both latitude and longitude, or neither.");
  return { lat: lat ?? null, lng: lng ?? null };
}

export function date(value, field, { optional = false } = {}) {
  if (absent(value, optional)) return value;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) throw invalid(field);
  return value;
}

export const sameState = (a, b) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
