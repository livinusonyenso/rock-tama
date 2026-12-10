"use client";
import { useActionState, type ReactNode } from "react";
import { useHydrated } from "@/lib/hydrated";

export type FormResult = { status: "idle" | "saved" | "error"; message?: string };
const idle: FormResult = { status: "idle" };

/**
 * A form posting to a Server Action that reports success or an error message (D-145). Shows a pending
 * label on its submit button and announces the result. The action decides everything; this is presentation.
 */
export function ActionForm({ action, submitLabel, pendingLabel = "Saving…", className = "", children }: {
  action: (previous: FormResult, form: FormData) => Promise<FormResult>;
  submitLabel: string;
  pendingLabel?: string;
  className?: string;
  children: ReactNode;
}) {
  const [result, formAction, pending] = useActionState(action, idle);
  const hydrated = useHydrated();
  return (
    <form action={formAction} className={className}>
      {children}
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending || !hydrated} className="focus-ring inline-flex min-h-11 items-center rounded-button bg-forest-850 px-5 text-sm font-semibold text-on-dark disabled:opacity-60">
          {pending ? pendingLabel : submitLabel}
        </button>
        <p role="status" aria-live="polite" data-form-result={result.status} className={`text-sm ${result.status === "error" ? "text-error" : "text-forest-850"}`}>
          {result.status === "error" ? result.message : result.status === "saved" ? (result.message ?? "Saved.") : ""}
        </p>
      </div>
    </form>
  );
}
