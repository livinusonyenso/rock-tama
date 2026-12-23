"use client";

import { useActionState, useEffect, useRef } from "react";
import { submitExportEnquiry } from "@/app/export/actions";
import { FormField as Field } from "@/components/forms/FormField";
import { buttonClassName } from "@/components/ui/button-styles";
import { enquiryProductOptions, HONEYPOT_FIELD } from "@/lib/enquiry";
import type { ExportEnquiryField, ExportFormState } from "@/lib/export-enquiry";

const initialState: ExportFormState = { status: "idle" };

const controlClass =
  "mt-2 block w-full rounded-button border border-ink-500 bg-white px-4 py-3 text-base text-ink-900 focus-ring aria-[invalid=true]:border-error";

/**
 * Export enquiry form (D-165). Client Component only for pending, error and success states; validation and
 * delivery happen in the submitExportEnquiry Server Action. Works without JavaScript.
 */
export function ExportEnquiryForm() {
  const [state, formAction, pending] = useActionState(submitExportEnquiry, initialState);
  const formRef = useRef<HTMLFormElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (state.status === "invalid") formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    if (state.status === "error" || state.status === "success") statusRef.current?.focus();
  }, [state]);

  if (state.status === "success") {
    return (
      <div ref={statusRef} tabIndex={-1} role="status" className="rounded-card bg-forest-850 p-8 text-on-dark focus-ring-dark">
        <h3 className="font-serif text-3xl font-semibold">Thank you, your export enquiry has been sent</h3>
        <p className="mt-4 text-lg">
          Your reference is <strong data-enquiry-reference>{state.reference}</strong>. We will reply to <strong>{state.email}</strong>.
        </p>
      </div>
    );
  }

  const values = state.status === "invalid" || state.status === "error" ? state.values : {};
  const error = (field: ExportEnquiryField) => (state.status === "invalid" ? state.fieldErrors[field] : undefined);
  const id = (field: ExportEnquiryField) => `export-${field}`;
  const control = (field: ExportEnquiryField, hint = false) => ({
    id: id(field),
    name: field,
    defaultValue: values[field] ?? "",
    "aria-invalid": Boolean(error(field)),
    "aria-describedby": [error(field) && `${id(field)}-error`, hint && `${id(field)}-hint`].filter(Boolean).join(" ") || undefined,
    className: controlClass,
  });
  const fieldProps = (field: ExportEnquiryField) => ({ id: id(field), error: error(field) });

  return (
    <form ref={formRef} action={formAction} noValidate aria-label="Export enquiry" className="grid gap-6 sm:grid-cols-2">
      <input type="hidden" name="type" value="export" />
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

      <Field label="Company or business name" {...fieldProps("company")}>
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
      <Field label="Destination country" {...fieldProps("country")}>
        <input {...control("country")} autoComplete="country-name" required />
      </Field>
      <Field label="Collection or delivery point (optional)" hint="For example a Lagos port" {...fieldProps("collection")}>
        <input {...control("collection", true)} />
      </Field>
      <Field label="Product" {...fieldProps("product")}>
        <select {...control("product")} required>
          <option value="">Choose a product</option>
          {enquiryProductOptions.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Approximate quantity" hint="For example 500 cartons or 1 container" {...fieldProps("quantity")}>
        <input {...control("quantity", true)} required />
      </Field>
      <Field label="Anything else we should know? (optional)" {...fieldProps("message")} wide>
        <textarea {...control("message")} rows={4} />
      </Field>

      {/* Spam trap (D-072): hidden from people and assistive technology; bots that fill it are rejected. */}
      <div aria-hidden="true" className="hidden">
        <label htmlFor={`export-${HONEYPOT_FIELD}`}>Leave this field empty</label>
        <input id={`export-${HONEYPOT_FIELD}`} name={HONEYPOT_FIELD} tabIndex={-1} autoComplete="off" defaultValue="" />
      </div>

      <div className="sm:col-span-2">
        <label className="flex items-start gap-3 text-base text-ink-700">
          <input
            type="checkbox"
            id={id("consent")}
            name="consent"
            value="yes"
            required
            defaultChecked={values.consent === "yes"}
            aria-invalid={Boolean(error("consent"))}
            aria-describedby={error("consent") ? `${id("consent")}-error` : undefined}
            className="mt-1 size-5 shrink-0 accent-forest-850 focus-ring"
          />
          <span>I agree that ROCK-TAMA may use these details to respond to this enquiry.</span>
        </label>
        {error("consent") && (
          <p id={`${id("consent")}-error`} className="mt-2 text-sm text-error">
            {error("consent")}
          </p>
        )}
      </div>

      <div className="sm:col-span-2">
        <button type="submit" disabled={pending} className={`${buttonClassName("primary", { surface: "light" })} disabled:cursor-wait disabled:opacity-70`}>
          {pending ? "Sending…" : "Send export enquiry"}
        </button>
      </div>
    </form>
  );
}
