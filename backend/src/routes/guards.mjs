import { createSessionGuards, fail } from "../auth/access.mjs";
import { hashValue, readSessionToken } from "../auth/security.mjs";
import { consumeAttempt, findSessionUser } from "../auth/store.mjs";
import { route } from "../http.mjs";

/**
 * Session guards for commerce routes. Identity, role and status always come from PostgreSQL (D-133).
 * - optionalSession: guests allowed; an approved or pending account counts as signed in, so purchases are linked to
 *   the buyer's account even before a driver or distributor is approved (D-159). Suspended or rejected: guest.
 * - requireRole(...roles): approved accounts of these roles (from auth/access.mjs).
 * - requireAccount(...roles): pending accounts too, for setting up a profile before approval.
 */
export function commerceGuards({ db, cookie }) {
  const { requireSession, requireRole } = createSessionGuards({ db, cookie });

  const optionalSession = route(async (request, response, next) => {
    const token = readSessionToken(request.get("cookie"), cookie.name);
    const user = token ? await findSessionUser(db, hashValue(token)) : null;
    response.locals.user = user && ["approved", "pending"].includes(user.status) ? user : null;
    next();
  });

  const requireAccount = (...roles) => (_request, response, next) => {
    const { role, status } = response.locals.user;
    if (!roles.includes(role)) return fail(response, 403, "role_forbidden", "Your account type cannot use this feature.");
    if (!["approved", "pending"].includes(status)) return fail(response, 403, "account_unavailable", "This account is not active.");
    return next();
  };

  /** Fixed-window rate limit per client IP, backed by auth.rate_limits (atomic across API processes). */
  const limit = (scope, attempts, seconds) => route(async (request, response, next) => {
    if (await consumeAttempt(db, scope, hashValue(request.ip), attempts, seconds)) return next();
    response.set("Retry-After", String(seconds));
    return fail(response, 429, "rate_limited", "Too many requests. Try again later.");
  });

  return { requireSession, requireRole, requireAccount, optionalSession, limit };
}

export const actorOf = (user) => ({ id: user.id, role: user.role });
