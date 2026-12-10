import express from "express";
import { fail } from "./auth/access.mjs";

/** An expected, client-facing failure. Anything else becomes a 500 with no detail. */
export class HttpError extends Error {
  constructor(status, code, message, detail) {
    super(message);
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

export const httpError = (status, code, message, detail) => new HttpError(status, code, message, detail);
export const notFound = (what = "Resource") => new HttpError(404, "not_found", `${what} not found.`);
export const forbidden = (message = "You cannot access this resource.") => new HttpError(403, "forbidden", message);

/** Wraps an async handler so rejected promises reach the error handler. */
export const route = (handler) => (request, response, next) =>
  Promise.resolve(handler(request, response, next)).catch(next);

function requireJson(request, response, next) {
  if (!request.is("application/json")) return fail(response, 415, "unsupported_media_type", "Send an application/json request.");
  return next();
}

/** JSON body parsing for one route. Bodies are small; compressed bodies are refused. */
export const json = (limit = "16kb") => [requireJson, express.json({ limit, inflate: false })];

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

/** CSRF: state-changing requests must come from an allowed storefront origin (same rule as D-132). */
export function originGuard(origins) {
  return (request, response, next) => {
    response.set("Cache-Control", "no-store");
    if (!safeMethods.has(request.method) && !origins.has(request.get("origin"))) {
      return fail(response, 403, "origin_forbidden", "The request origin is not allowed.");
    }
    return next();
  };
}

/** Offset pagination: ?page=1&pageSize=20 (max 100). */
export function pagination(query) {
  const page = Math.max(1, Number.parseInt(query.page ?? "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(1, Number.parseInt(query.pageSize ?? "20", 10) || 20));
  return { page, pageSize, limit: pageSize, offset: (page - 1) * pageSize };
}

export const paged = (items, total, { page, pageSize }) => ({ items, page, pageSize, total });

/** Central error handler: consistent { error: { code, message } } bodies; logs codes only, never payloads. */
export function errorHandler(label) {
  return (error, _request, response, next) => {
    if (response.headersSent) return next(error);
    if (error instanceof HttpError) {
      return response.status(error.status).json({ error: { code: error.code, message: error.message, ...(error.detail ? { detail: error.detail } : {}) } });
    }
    if (error.type === "entity.too.large") return fail(response, 413, "request_too_large", "The request body is too large.");
    if (["entity.parse.failed", "request.size.invalid", "request.aborted", "charset.unsupported", "encoding.unsupported"].includes(error.type)) {
      return fail(response, 400, "invalid_input", "Send a valid JSON request.");
    }
    if (error.code === "42501") return fail(response, 403, "forbidden", "This action is not allowed.");
    if (error.code === "23514" || error.code === "22P02" || error.code === "22003") {
      return fail(response, 400, "invalid_input", "One or more values are not allowed.");
    }
    console.error(`${label} request failed`, { code: error.code ?? error.name });
    return fail(response, 500, "internal_error", "Unable to complete the request.");
  };
}
