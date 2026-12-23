import type { IconName } from "@/types/content";

/**
 * /export (D-165): for buyers who want to export ROCK-TAMA water. Owner facts (2026-12-23): all listed packs can be
 * exported; no minimum order; Pillar Pole Limited holds an NEPC Exporters' Registration Certificate (claim
 * nepcExporterRegistration); the form asks for the destination country and, optionally, a collection or delivery
 * point. No prices, shipping terms, lead times or countries served are stated.
 */
export const exportPage = {
  metaTitle: "Export ROCK-TAMA Water",
  metaDescription:
    "Export ROCK-TAMA Natural Spring Water from Nanka, Nigeria. All packs available for export; send an export enquiry.",
  header: {
    eyebrow: "Export",
    title: "Export ROCK-TAMA water",
    description: "Take ROCK-TAMA Natural Spring Water to your market. Tell us where you are shipping to and what you need, and our team will get back to you.",
  },
  products: {
    eyebrow: "What you can export",
    heading: "Every pack in our range",
    description: "All of our packs are available for export, with no minimum order.",
    actionLabel: "View product",
  },
  process: {
    eyebrow: "How it works",
    heading: "From enquiry to shipment",
    steps: [
      { icon: "file-text", title: "Send an enquiry", text: "Tell us the destination country, the packs you want and roughly how many." },
      { icon: "clipboard-check", title: "We confirm the details", text: "Our team confirms availability, documents and price with you." },
      { icon: "truck", title: "Arrange shipping", text: "We agree where and when the goods are collected or delivered." },
    ] satisfies readonly { icon: IconName; title: string; text: string }[],
  },
  certificate: {
    eyebrow: "Registered exporter",
    heading: "Registered with the Nigerian Export Promotion Council",
    linkLabel: "View certificate",
  },
  enquiry: {
    eyebrow: "Export enquiry",
    heading: "Tell us about your export order",
    description: "We reply by email or phone. Prices and shipping are agreed with you directly.",
  },
} as const;
