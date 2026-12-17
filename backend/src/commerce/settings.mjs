import { HttpError } from "../http.mjs";
import { integer, number, object, onlyKeys, text } from "../validate.mjs";

export async function getSettings(db, keys) {
  const { rows } = await db.query("SELECT key, value FROM commerce.settings WHERE key = ANY($1::text[])", [keys]);
  return Object.fromEntries(rows.map((row) => [row.key, row.value]));
}

const kobo = (value, field) => integer(value, field, { min: 0, max: 100_000_000 });

function feeRule(value, field) {
  onlyKeys(object(value, field), ["baseKobo", "perLoadUnitKobo"]);
  return { baseKobo: kobo(value.baseKobo, `${field}.baseKobo`), perLoadUnitKobo: kobo(value.perLoadUnitKobo, `${field}.perLoadUnitKobo`) };
}

/** Validators for admin-editable settings. Each returns the complete stored value. */
export const settingValidators = {
  delivery_fee(value) {
    onlyKeys(object(value), ["baseKobo", "perLoadUnitKobo", "byState"]);
    const byState = object(value.byState ?? {}, "byState");
    if (Object.keys(byState).length > 37) throw new HttpError(400, "invalid_input", "At most 37 state rules.");
    return {
      ...feeRule({ baseKobo: value.baseKobo, perLoadUnitKobo: value.perLoadUnitKobo }, "delivery_fee"),
      byState: Object.fromEntries(Object.entries(byState).map(([name, rule]) => [text(name, "byState", { min: 2, max: 40 }), feeRule(rule, `byState.${name}`)])),
      configured: true,
    };
  },
  commission(value) {
    onlyKeys(object(value), ["percentBasisPoints"]);
    return { percentBasisPoints: integer(value.percentBasisPoints, "percentBasisPoints", { min: 0, max: 5000 }), configured: true };
  },
  matching(value) {
    onlyKeys(object(value), ["weights", "maxDistanceKm", "retrySeconds", "notifyAfterAttempts"]);
    const weights = onlyKeys(object(value.weights, "weights"), ["distance", "workload", "capacity", "vehicle", "serviceArea"]);
    const retrySeconds = value.retrySeconds;
    if (!Array.isArray(retrySeconds) || retrySeconds.length < 1 || retrySeconds.length > 10) throw new HttpError(400, "invalid_input", "retrySeconds needs 1–10 entries.");
    return {
      weights: Object.fromEntries(["distance", "workload", "capacity", "vehicle", "serviceArea"].map((name) => [name, number(weights[name], `weights.${name}`, { min: 0, max: 1 })])),
      maxDistanceKm: number(value.maxDistanceKm, "maxDistanceKm", { min: 1, max: 500 }),
      retrySeconds: retrySeconds.map((seconds) => integer(seconds, "retrySeconds", { min: 15, max: 86_400 })),
      notifyAfterAttempts: integer(value.notifyAfterAttempts, "notifyAfterAttempts", { min: 1, max: 20 }),
    };
  },
  bank_transfer(value) {
    onlyKeys(object(value), ["bankName", "accountName", "accountNumber"]);
    return {
      bankName: text(value.bankName, "bankName", { min: 2, max: 80 }),
      accountName: text(value.accountName, "accountName", { min: 2, max: 120 }),
      accountNumber: text(value.accountNumber, "accountNumber", { pattern: /^[0-9]{10}$/ }),
      configured: true,
    };
  },
  reservation(value) {
    onlyKeys(object(value), ["minutes"]);
    return { minutes: integer(value.minutes, "minutes", { min: 10, max: 1440 }) };
  },
};

export const SETTING_KEYS = Object.keys(settingValidators);

export async function updateSetting(db, actorId, key, value) {
  const validate = settingValidators[key];
  if (!validate) throw new HttpError(404, "not_found", "Setting not found.");
  const stored = validate(value);
  await db.query(
    "UPDATE commerce.settings SET value = $2::jsonb, updated_at = statement_timestamp(), updated_by = $3 WHERE key = $1",
    [key, JSON.stringify(stored), actorId],
  );
  return stored;
}

