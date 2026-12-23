import type { Metadata } from "next";
import { PartnersLanding } from "@/components/partners/PartnersLanding";
import { partners } from "@/content/partners";

export const metadata: Metadata = {
  title: partners.metaTitle,
  description: partners.metaDescription,
};

/** /partner-with-us: overview of the partner pages (D-165). */
export default function PartnerWithUsPage() {
  return <PartnersLanding />;
}
