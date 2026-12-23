import type { ReactNode } from "react";

type FormFieldProps = { label: string; id: string; error?: string; hint?: string; wide?: boolean; children: ReactNode };

/**
 * Label, optional hint, control and error message for the partner enquiry forms (insurance D-164, export D-165).
 * The control itself links the hint and error through aria-describedby (`<id>-hint`, `<id>-error`).
 */
export function FormField({ label, id, error, hint, wide = false, children }: FormFieldProps) {
  return (
    <div className={wide ? "sm:col-span-2" : undefined}>
      <label htmlFor={id} className="block text-base font-semibold text-ink-900">
        {label}
      </label>
      {hint && (
        <p id={`${id}-hint`} className="mt-1 text-sm text-ink-500">
          {hint}
        </p>
      )}
      {children}
      {error && (
        <p id={`${id}-error`} className="mt-2 text-sm text-error">
          {error}
        </p>
      )}
    </div>
  );
}
