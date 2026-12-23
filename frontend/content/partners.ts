import type { IconName, RouteKey } from "@/types/content";

/**
 * /partner-with-us (D-165): overview behind the "Partner With Us" nav dropdown, and its destination before
 * JavaScript loads. One card per partner page; keep in step with the dropdown in content/navigation.ts.
 */
export const partners = {
  metaTitle: "Partner With Us",
  metaDescription: "Work with ROCK-TAMA: insure your goods, export our water or become a franchise partner.",
  header: {
    eyebrow: "Partner with us",
    title: "Partner with ROCK-TAMA",
    description: "Ways for businesses to work with us beyond buying water.",
  },
  cards: [
    { route: "insurance", icon: "handshake", title: "Insurance", text: "Ask about insurance for your goods, or advertise your cover as an insurance company.", action: "Insure your goods" },
    { route: "export", icon: "globe", title: "Export", text: "Take ROCK-TAMA water to markets outside Nigeria. All packs, no minimum order.", action: "Export our water" },
    { route: "franchise", icon: "store", title: "Franchise", text: "Find out about becoming a ROCK-TAMA franchise partner.", action: "Franchise opportunities" },
  ] satisfies readonly { route: RouteKey; icon: IconName; title: string; text: string; action: string }[],
} as const;
