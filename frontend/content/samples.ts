import type { ClaimId } from "@/content/claims";
import type { MediaAsset, RouteKey } from "@/types/content";

/**
 * "Coming soon" sample designs on /shop (D-172). Owner-supplied concept images of products that are not made or
 * sold yet: no price, no basket action, only a route to register interest. Label wording on the images is not final.
 */
export const sampleProducts = {
  eyebrow: "Coming soon",
  heading: "Sample designs",
  description: "New ROCK-TAMA products we are working on. These are sample designs and are not for sale yet.",
  badge: "Sample, not yet available",
  note: "Sample design. Label wording is not final and makes no health or safety claim. Not for sale.",
  action: { label: "Register your interest", route: "contact" },
  items: [
    {
      id: "infant-bottle",
      title: "ROCK-TAMA for Infants",
      claim: "sampleInfantLabel",
      media: { label: "Sample infant bottle design", alt: "Sample design: clear ROCK-TAMA bottle labelled for infants, with a feeding teat beside it", src: "/images/samples/infant-bottle.webp", aspect: "2/3", shape: "rect", objectPosition: "50% 50%" },
    },
    {
      id: "glass-carafe",
      title: "ROCK-TAMA Glass Carafe",
      media: { label: "Sample glass carafe design", alt: "Sample design: round clear glass ROCK-TAMA carafe with a cork stopper", src: "/images/samples/glass-carafe.webp", aspect: "2/3", shape: "rect" },
    },
  ],
} as const satisfies {
  action: { label: string; route: RouteKey };
  items: readonly { id: string; title: string; claim?: ClaimId; media: MediaAsset }[];
} & Record<string, unknown>;
