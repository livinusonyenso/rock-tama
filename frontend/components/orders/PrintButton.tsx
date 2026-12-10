"use client";
import { Icon } from "@/components/icons/Icon";

/** Opens the browser's print dialog (save as PDF there too). Client island for the click handler only. */
export function PrintButton({ className }: { className: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={className}>
      <Icon name="file-text" className="size-4" />Print
    </button>
  );
}
