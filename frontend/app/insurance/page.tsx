import type { Metadata } from "next";
import { InsuranceLanding } from "@/components/insurance/InsuranceLanding";
import { insurance } from "@/content/insurance";

export const metadata: Metadata = {
  title: insurance.metaTitle,
  description: insurance.metaDescription,
};

/** /insurance: insure your goods, plus advertising enquiries from insurance companies (D-164). */
export default function InsurancePage() {
  return <InsuranceLanding />;
}
