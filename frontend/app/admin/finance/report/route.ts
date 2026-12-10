import { connection } from "next/server";
import { liveAdmin } from "@/lib/server/admin-console";
import { commerceRaw } from "@/lib/server/commerce-api";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Payments CSV for a period (D-147), streamed from the API with the admin's own session. The API audits each export. */
export async function GET(request: Request) {
  await connection();
  if (!(await liveAdmin())) return new Response("Not found", { status: 404 });
  const url = new URL(request.url);
  const range = new URLSearchParams();
  for (const key of ["from", "to"]) { const value = url.searchParams.get(key) ?? ""; if (DATE.test(value)) range.set(key, value); }
  const upstream = await commerceRaw(`/admin/finance/report.csv?${range}`);
  if (!upstream?.ok || !upstream.headers.get("content-type")?.startsWith("text/csv")) return new Response("The report is unavailable. Please try again.", { status: 502, headers: { "cache-control": "no-store" } });
  return new Response(upstream.body, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": upstream.headers.get("content-disposition") ?? 'attachment; filename="rocktama-payments.csv"',
      "cache-control": "private, no-store",
    },
  });
}
