import { redirect } from "next/navigation";
import { resolveHref } from "@/lib/navigation";

/** Receipts are opened from their order (D-144); the bare path leads to the order lookup. */
export default function ReceiptsIndex() {
  redirect(resolveHref("orders") ?? "/");
}
