import type { Highlight } from "@/types/content";

/** The trust strip uses the exact wording from the claims register. */
export const homePurityHighlights: readonly Pick<Highlight, "icon" | "claim">[] = [
  { icon: "droplet", claim: "sensoryQuality" },
  { icon: "waves", claim: "lowTdsAndPh" },
  { icon: "flask-conical", claim: "heavyMetalsNotDetected" },
  { icon: "bug-off", claim: "pathogensAbsent" },
  { icon: "leaf", claim: "pesticidesNotDetected" },
  { icon: "clipboard-check", claim: "labTestedAndNafdacRegistered" },
];

/** Quality highlights used on the shop and product pages. */
export const purityHighlights: readonly Highlight[] = [
  { icon: "droplet", label: "Colourless\n& Odourless", claim: "sensoryQuality" },
  { icon: "leaf", label: "Pesticides\nNot Detected", claim: "pesticidesNotDetected" },
  { icon: "waves", label: "Low TDS\n(7–8 mg/L)", claim: "lowTds" },
  { icon: "flask-conical", label: "Heavy Metals\nNot Detected", claim: "heavyMetalsNotDetected" },
  { icon: "bug-off", label: "Pathogens\nAbsent", claim: "pathogensAbsent" },
  { icon: "clipboard-check", label: "Lab Tested", claim: "labTested" },
];

/** §7 indicators: only lab-backed claims (D-161, reports of 10 Nov 2026). */
export const qualityIndicators: readonly Highlight[] = [
  { icon: "droplet", label: "Low TDS\n7–8 mg/L", claim: "lowTds" },
  { icon: "waves", label: "Colourless\n& Odourless", claim: "sensoryQuality" },
  { icon: "leaf", label: "Pesticides\nNot Detected", claim: "pesticidesNotDetected" },
  { icon: "flask-conical", label: "Lab\nTested", claim: "labTested" },
];
