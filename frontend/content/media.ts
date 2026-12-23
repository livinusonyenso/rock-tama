import { site } from "@/content/site";
import type { MediaAsset } from "@/types/content";

/** Owner-supplied artwork. One image reference shared by home, catalogue and enquiry pages. */
export const storefrontMedia = {
  bottle750: { label: "750 ml Bottle Image", alt: `${site.name} 750 ml bottle with a blue label and blue cap`, src: "/images/herob/rock-tama-bottle-small.webp", aspect: "3/10", shape: "bottle" },
  bottle15: { label: "1.5 L Bottle Image", alt: `${site.name} 1.5 litre bottle with a blue label and blue cap`, src: "/images/herob/site/bottle-1-5l.webp", aspect: "3/8", shape: "bottle" },
  cartons: { label: "Carton Pack Image", alt: `${site.name} white carton printed "24 × 75cl bottles"`, src: "/images/herob/site/carton-24x750.webp", aspect: "7/4", shape: "rect" },
  distributor: { label: "Distributor Supply Image", alt: `Concept: ${site.name} cartons stacked on a distributor pallet`, src: "/images/herob/site/pallet-24x750.webp", aspect: "2/1", shape: "rect" },
  origin: { label: "Story Section Image (Landscape)", alt: "Illustrated green landscape with a flowing stream, trees and distant hills", src: "/images/origin/origin-landscape.webp", aspect: "3/1", shape: "rect", objectPosition: "50% 60%" },
} as const satisfies Record<string, MediaAsset>;

/** Decorative supplied artwork; not documentary photography of the Nanka spring. */
/** Decorative supplied spring artwork (waterfall, leaves, misty water) behind Quality & Safety + the supply banner (D-108). */
export const qualityBackground = { src: "/images/quality/spring-band.webp", width: 1672, height: 941 } as const;

export const heroBackground = { src: "/images/herob/waterfall-bg.webp", width: 3344, height: 1882 } as const;

/** Home range image variants only. No SKU, availability or pack-quantity changes. */
/** Home range image variants only (D-167: blue-cap artwork from public/images/herob). No SKU, availability or pack-quantity changes. */
export const rangeMediaVariants: Partial<Record<string, readonly MediaAsset[]>> = {
  "750ml-glass-bottle": [storefrontMedia.bottle750, { label: "750 ml bottle, second view", alt: "ROCK-TAMA 750 ml bottle with a blue label and blue cap, second view", src: "/images/herob/site/bottle-750ml-alt.webp", aspect: storefrontMedia.bottle750.aspect, shape: "bottle" }],
  "1-5l-bottle": [storefrontMedia.bottle15, { label: "Twelve 1.5 L bottles", alt: "Concept: twelve ROCK-TAMA 1.5 litre blue-cap bottles grouped as a pack", src: "/images/herob/site/pack-12x1-5l.webp", aspect: storefrontMedia.bottle15.aspect }],
  "carton-packs": [storefrontMedia.cartons,
    { label: "Pack of twelve 750 ml bottles", alt: "Concept: twelve ROCK-TAMA 750 ml blue-cap bottles grouped as a pack", src: "/images/herob/site/pack-12x750.webp", aspect: "4/3" },
    { label: "Twelve 1.5 L bottles", alt: "Concept: twelve ROCK-TAMA 1.5 litre blue-cap bottles grouped as a pack", src: "/images/herob/site/pack-12x1-5l.webp", aspect: "4/3" },
  ],
  distributor: [storefrontMedia.distributor, { label: "Carton of 24 × 75cl", alt: "ROCK-TAMA white carton printed 24 × 75cl bottles", src: "/images/herob/site/carton-24x750.webp", aspect: "4/3" }],
};

export const rangeMediaNotices: Partial<Record<string, string>> = {
  "750ml-glass-bottle": "Proposed packaging artwork",
};
