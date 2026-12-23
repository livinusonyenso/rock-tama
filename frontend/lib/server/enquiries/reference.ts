import "server-only";

/** Short, human-readable reference shown to the customer and included in the email (e.g. RT-20261223-3F9A1C). */
export function newReference(now = new Date()): string {
  const date = now.toISOString().slice(0, 10).replaceAll("-", "");
  return `RT-${date}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
}
