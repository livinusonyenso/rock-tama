import "server-only";
import { productBySlug } from "@/content/products";
import { MIXED_PRODUCTS, type Enquiry } from "@/lib/enquiry";
import type { ExportEnquiry } from "@/lib/export-enquiry";
import { coverLabel, type InsuranceEnquiry } from "@/lib/insurance-enquiry";

type Stamp = { reference: string; receivedAt: string };
export type WholesaleEnquiryRecord = Enquiry & Stamp;
/** D-164: insurance enquiries carry `type` ("cover" or "advertise"); wholesale records have none. */
export type InsuranceEnquiryRecord = InsuranceEnquiry & Stamp;
/** D-165: export enquiries (`type: "export"`). */
export type ExportEnquiryRecord = ExportEnquiry & Stamp;
export type EnquiryRecord = WholesaleEnquiryRecord | InsuranceEnquiryRecord | ExportEnquiryRecord;

export const productLabel = (slug: string) =>
  slug === MIXED_PRODUCTS ? "Several products" : (productBySlug(slug)?.name ?? slug);

export function enquirySubject(record: EnquiryRecord): string {
  if ("type" in record && record.type === "export") {
    return `Export enquiry ${record.reference}: ${productLabel(record.product)}, ${record.quantity} to ${record.country} (${record.company})`;
  }
  if ("type" in record) {
    return record.type === "cover"
      ? `Goods insurance request ${record.reference}: ${coverLabel(record.cover)} (${record.name})`
      : `Insurance advertising enquiry ${record.reference}: ${record.company}`;
  }
  return `Wholesale enquiry ${record.reference}: ${productLabel(record.product)} × ${record.quantity} ${record.unit} (${record.name})`;
}

export function enquiryText(record: EnquiryRecord): string {
  const head = [`Reference: ${record.reference}`, `Received: ${record.receivedAt}`, ""];
  if ("type" in record && record.type === "export") {
    return [
      ...head,
      "EXPORT ENQUIRY",
      "",
      `Company: ${record.company}`,
      `Contact person: ${record.name}`,
      `Email: ${record.email}`,
      `Phone: ${record.phone}`,
      `Destination country: ${record.country}`,
      `Collection / delivery point: ${record.collection || "(not given)"}`,
      `Product: ${productLabel(record.product)}`,
      `Quantity: ${record.quantity}`,
      "",
      "Details:",
      record.message || "(none)",
    ].join("\n");
  }
  if ("type" in record && record.type === "cover") {
    return [
      ...head,
      "GOODS INSURANCE REQUEST. The customer agreed that we may share these details with an insurance company.",
      "",
      `Name / business: ${record.name}`,
      `Email: ${record.email}`,
      `Phone: ${record.phone}`,
      `Wants to insure: ${coverLabel(record.cover)}`,
      `Approximate value: ${record.value || "(not given)"}`,
      `Location: ${record.location}`,
      "",
      "Details:",
      record.message || "(none)",
    ].join("\n");
  }
  if ("type" in record) {
    return [
      ...head,
      "INSURANCE COMPANY: ADVERTISING ENQUIRY",
      "",
      `Company: ${record.company}`,
      `Contact person: ${record.name}`,
      `Email: ${record.email}`,
      `Phone: ${record.phone}`,
      "",
      "Cover offered / how they would like to advertise:",
      record.message,
    ].join("\n");
  }
  return [
    ...head,
    `Name / business: ${record.name}`,
    `Email: ${record.email}`,
    `Phone: ${record.phone}`,
    `Product: ${productLabel(record.product)}`,
    `Quantity: ${record.quantity} ${record.unit}`,
    `Delivery location: ${record.location}`,
    "",
    "Additional requirements:",
    record.message || "(none)",
  ].join("\n");
}

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);

export function enquiryHtml(record: EnquiryRecord): string {
  return `<pre style="font:14px/1.5 system-ui,sans-serif;white-space:pre-wrap">${escapeHtml(enquiryText(record))}</pre>`;
}
