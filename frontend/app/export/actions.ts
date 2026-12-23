"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { HONEYPOT_FIELD } from "@/lib/enquiry";
import { exportEnquirySchema, type ExportEnquiryField, type ExportFormState } from "@/lib/export-enquiry";
import { deliverEnquiry } from "@/lib/server/enquiries/deliver";
import { newReference } from "@/lib/server/enquiries/reference";
import { enquiryRateLimit, getDeliveryConfig } from "@/lib/server/env";
import { isRateLimited } from "@/lib/server/rate-limit";

const FAILED = "Your enquiry could not be sent right now. Please try again in a few minutes.";

/**
 * Export enquiry Server Action (D-165). Same protections and delivery as the wholesale and insurance enquiries
 * (honeypot, per-client rate limit, configured adapter); success only after delivery succeeded (D-066).
 */
export async function submitExportEnquiry(_previous: ExportFormState, formData: FormData): Promise<ExportFormState> {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && key !== HONEYPOT_FIELD && !key.startsWith("$")) values[key] = value;
  }

  if (String(formData.get(HONEYPOT_FIELD) ?? "") !== "") {
    return { status: "error", message: FAILED, values };
  }

  const requestHeaders = await headers();
  const client = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() || requestHeaders.get("x-real-ip") || "local";
  const { max, windowMs } = enquiryRateLimit();
  if (isRateLimited(`export:${client}`, max, windowMs)) {
    return { status: "error", message: "Too many enquiries were sent from this connection. Please wait a few minutes and try again.", values };
  }

  const parsed = exportEnquirySchema.safeParse(values);
  if (!parsed.success) {
    const flat = z.flattenError(parsed.error).fieldErrors as Partial<Record<ExportEnquiryField, string[]>>;
    const fieldErrors = Object.fromEntries(
      Object.entries(flat).map(([field, messages]) => [field, messages?.[0] ?? "Check this field."]),
    ) as Partial<Record<ExportEnquiryField, string>>;
    return { status: "invalid", fieldErrors, values };
  }

  const record = { ...parsed.data, reference: newReference(), receivedAt: new Date().toISOString() };
  const result = await deliverEnquiry(record, getDeliveryConfig());
  if (!result.ok) {
    console.error(`[export] delivery failed (${record.reference}): ${result.reason}`);
    return { status: "error", message: FAILED, values };
  }

  return { status: "success", reference: record.reference, email: record.email };
}
