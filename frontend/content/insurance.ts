import type { IconName } from "@/types/content";

/**
 * /insurance: "Insure your goods" (D-164). Customers ask for cover for their goods; insurance companies
 * ask to advertise. ROCK-TAMA passes requests on and sells no insurance itself. No partner names, prices or
 * policy terms until real ones are supplied: the partners block says "Coming soon" (owner decision).
 */

/** What a customer can ask to insure. `value` is stored with the enquiry; `label` is shown and emailed. */
export const insuranceCoverOptions = [
  { value: "shop-stock", label: "Stock in my shop or store" },
  { value: "warehouse", label: "Goods in my warehouse" },
  { value: "transit", label: "Goods in transit (on the road)" },
  { value: "other", label: "Something else" },
] as const;

export const insurance = {
  metaTitle: "Insure Your Goods",
  metaDescription:
    "Ask about insurance for your stock, warehouse goods and deliveries, or advertise your insurance cover to ROCK-TAMA customers.",
  header: {
    eyebrow: "Insurance",
    title: "Insure your goods",
    description:
      "Protect the stock you buy, store and move. Tell us what you would like to insure and we will put you in touch with an insurance company.",
  },
  cover: {
    eyebrow: "What you can ask about",
    heading: "Cover for the goods you buy, store and move",
    items: [
      { icon: "store", title: "Stock in your shop", text: "The water and other goods you keep for sale in your shop or store." },
      { icon: "warehouse", title: "Goods in your warehouse", text: "Bulk stock held in a warehouse or depot before it is sold or delivered." },
      { icon: "truck", title: "Goods in transit", text: "Goods on the road between our supply point, your store and your customers." },
    ] satisfies readonly { icon: IconName; title: string; text: string }[],
  },
  process: {
    eyebrow: "How it works",
    heading: "Three simple steps",
    steps: [
      { icon: "file-text", title: "Tell us what you need", text: "Fill in the short form below with the goods you want to insure." },
      { icon: "handshake", title: "We connect you", text: "With your permission, we pass your request to an insurance company." },
      { icon: "clipboard-check", title: "Choose your cover", text: "The insurance company contacts you with its options and prices." },
    ] satisfies readonly { icon: IconName; title: string; text: string }[],
  },
  request: {
    eyebrow: "Request insurance",
    heading: "Ask about insurance for your goods",
    description: "Tell us what you would like to insure. We reply by email or phone.",
  },
  partners: {
    eyebrow: "Our insurance partners",
    heading: "Insurance partners",
    badge: "Coming soon",
    text: "We are bringing insurance companies on board. Their names and contact details will appear here.",
  },
  insurers: {
    eyebrow: "For insurance companies",
    heading: "Advertise your cover to our customers",
    description:
      "Reach the shops, distributors and businesses that buy ROCK-TAMA water. Tell us about the cover you offer and how you would like to advertise.",
  },
  disclaimer:
    "ROCK-TAMA is not an insurance company. We do not sell, arrange or give advice on insurance. Cover, prices and terms come from the insurance company you choose.",
} as const;
