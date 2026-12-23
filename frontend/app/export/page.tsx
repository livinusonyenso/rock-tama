import type { Metadata } from "next";
import { ExportLanding } from "@/components/export/ExportLanding";
import { exportPage } from "@/content/export";

export const metadata: Metadata = {
  title: exportPage.metaTitle,
  description: exportPage.metaDescription,
};

/** /export: export enquiries and the NEPC exporter registration (D-165). */
export default function ExportPage() {
  return <ExportLanding />;
}
