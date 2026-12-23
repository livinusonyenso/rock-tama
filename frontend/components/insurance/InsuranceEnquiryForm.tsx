"use client";

import { useActionState, useEffect, useRef, type ReactNode } from "react";
import { submitInsuranceEnquiry } from "@/app/insurance/actions";
import { buttonClassName } from "@/components/ui/button-styles";
import { insuranceCoverOptions } from "@/content/insurance";
import { HONEYPOT_FIELD } from "@/lib/enquiry";
import type { InsuranceEnquiryField, InsuranceEnquiryType, InsuranceFormState } from "@/lib/insurance-enquiry";

const initialState: InsuranceFormState = { status: "idle" };

const controlClass =
  "mt-2 block w-full rounded-button border border-ink-500 bg-white px-4 py-3 text-base text-ink-900 focus-ring aria-[invalid=true]:border-error";

const consentText: Record<InsuranceEnquiryType, string> = {
  cover: "I agree that ROCK-TAMA may use these details to reply to me and share them with an insurance company about this request.",
  advertise: "I agree that ROCK-TAMA may use these details to respond to this enquiry.",
};

/**
 * Insurance enquiry form (D-164), one per kind: "cover" (insure my goods) or "advertise" (insurance companies).
 * Client Component only for pending, error and success states; validation and delivery happen in the
 * submitInsuranceEnquiry Server Action. Works without JavaScript. Field ids are prefixed with the kind,
 * because both forms share one page.
 */
export function InsuranceEnquiryForm({ type }: { type: InsuranceEnquiryType }) {
  const [state, formAction, pending] = useActionState(submitInsuranceEnquiry, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.status === "invalid") formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    if (state.status === "error" || state.status === "success") statusRef.current?.focus();
  }, [state]);

  if (state.status === "success") {
    return (
      <div ref={statusRef} tabIndex={-1} role="status" className="rounded-card bg-forest-850 p-8 text-on-dark focus-ring-dark">
        <h3 className="font-serif text-3xl font-semibold">Thank you, your {type === "cover" ? "request" : "enquiry"} has been sent</h3>
        <p className="mt-4 text-lg">
          Your reference is <strong data-enquiry-reference>{state.reference}</strong>. We will reply to <strong>{state.email}</strong>.
        </p>
      </div>
    );
  }

  const values = state.status === "invalid" || state.status === "error" ? state.values : {};
  const value = (field: string) => values[field] ?? "";
  const error = (field: InsuranceEnquiryField) => (state.status === "invalid" ? state.fieldErrors[field] : undefined);
  const id = (field: InsuranceEnquiryField) => `${type}-${field}`;
  const control = (field: InsuranceEnquiryField, hint = false) => ({
    id: id(field),
    name: field,
    defaultValue: value(field),
    "aria-invalid": Boolean(error(field)),
    "aria-describedby": [error(field) && `${id(field)}-error`, hint && `${id(field)}-hint`].filter(Boolean).join(" ") || undefined,
    className: controlClass,
  });
  const fieldProps = (field: InsuranceEnquiryField) => ({ id: id(field), error: error(field) });

  return (
    <form ref={formRef} action={formAction} noValidate aria-label={type === "cover" ? "Insurance request" : "Insurance company enquiry"} className="grid gap-6 sm:grid-cols-2">
      <input type="hidden" name="type" value={type} />
      {state.status === "error" && (
        <div ref={statusRef} tabIndex={-1} role="alert" className="rounded-button border border-error bg-white p-4 text-error focus-ring sm:col-span-2">
          {state.message}
        </div>
      )}
      {state.status === "invalid" && (
        <p role="alert" className="text-error sm:col-span-2">
          Please correct the highlighted fields.
        </p>
      )}

      {type === "cover" ? (
        <>
          <Field label="Name or business name" {...fieldProps("name")}>
            <input {...control("name")} autoComplete="organization" required />
          </Field>
          <Field label="Email address" {...fieldProps("email")}>
            <input {...control("email")} type="email" autoComplete="email" required />
          </Field>
          <Field label="Phone number" {...fieldProps("phone")}>
            <input {...control("phone")} type="tel" autoComplete="tel" required />
          </Field>
          <Field label="What would you like to insure?" {...fieldProps("cover")}>
            <select {...control("cover")} required>
              <option value="">Choose one</option>
              {insuranceCoverOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Approximate value of the goods (optional)" hint="For example ₦2,000,000" {...fieldProps("value")}>
            <input {...control("value", true)} inputMode="text" />
          </Field>
          <Field label="Town and state" {...fieldProps("location")}>
            <input {...control("location")} autoComplete="address-level2" required />
          </Field>
          <Field label="Anything else we should know? (optional)" {...fieldProps("message")} wide>
            <textarea {...control("message")} rows={4} />
          </Field>
        </>
      ) : (
        <>
          <Field label="Insurance company name" {...fieldProps("company")}>
            <input {...control("company")} autoComplete="organization" required />
          </Field>
          <Field label="Contact person" {...fieldProps("name")}>
            <input {...control("name")} autoComplete="name" required />
          </Field>
          <Field label="Email address" {...fieldProps("email")}>
            <input {...control("email")} type="email" autoComplete="email" required />
          </Field>
          <Field label="Phone number" {...fieldProps("phone")}>
            <input {...control("phone")} type="tel" autoComplete="tel" required />
          </Field>
          <Field label="The cover you offer and how you would like to advertise" {...fieldProps("message")} wide>
            <textarea {...control("message")} rows={5} required />
          </Field>
        </>
      )}

      {/* Spam trap (D-072): hidden from people and assistive technology; bots that fill it are rejected. */}
      <div aria-hidden="true" className="hidden">
        <label htmlFor={`${type}-${HONEYPOT_FIELD}`}>Leave this field empty</label>
        <input id={`${type}-${HONEYPOT_FIELD}`} name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>

      <div className="sm:col-span-2">
        <label className="flex items-start gap-3 text-base text-ink-700">
          <input
            type="checkbox"
            id={id("consent")}
            name="consent"
            value="yes"
            required
            defaultChecked={value("consent") === "yes"}
            aria-invalid={Boolean(error("consent"))}
            aria-describedby={error("consent") ? `${id("consent")}-error` : undefined}
            className="mt-1 size-5 shrink-0 accent-forest-850 focus-ring"
          />
          <span>{consentText[type]}</span>
        </label>
        {error("consent") && (
          <p id={`${id("consent")}-error`} className="mt-2 text-sm text-error">
            {error("consent")}
          </p>
        )}
      </div>

      <div className="sm:col-span-2">
        <button type="submit" disabled={pending} className={`${buttonClassName("primary", { surface: "light" })} disabled:cursor-wait disabled:opacity-70`}>
          {pending ? "Sending…" : type === "cover" ? "Send request" : "Send enquiry"}
        </button>
      </div>
    </form>
  );
}

type FieldProps = { label: string; id: string; error?: string; hint?: string; wide?: boolean; children: ReactNode };

function Field({ label, id, error, hint, wide = false, children }: FieldProps) {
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
