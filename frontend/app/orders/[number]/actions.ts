"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { commerceCall, isOrderNumber, orderTokenFor, PAYMENT_REFERENCE, type StartedPayment } from "@/lib/server/commerce-api";
import { orderHref } from "@/lib/navigation";

/**
 * Order page actions (D-144). Every decision (amount, whether the order is payable, whether a transfer is
 * paid) is made by the commerce API; these actions only pass the customer's choice and this browser's order
 * access through, then re-render the page from the API's answer.
 */
export type PaymentActionState = {
  status: "idle" | "error" | "transfer";
  message?: string;
  transfer?: Pick<StartedPayment, "reference" | "amountKobo" | "bankDetails" | "instructions">;
};

const failure = (message: string): PaymentActionState => ({ status: "error", message });

async function access(orderNumber: string) {
  if (!isOrderNumber(orderNumber)) return null;
  return { orderToken: await orderTokenFor(orderNumber) };
}

/** Starts card (Paystack or the labelled sandbox) or bank transfer for an unpaid order. */
export async function startPayment(orderNumber: string, _previous: PaymentActionState, form: FormData): Promise<PaymentActionState> {
  const scope = await access(orderNumber);
  if (!scope) return failure("This order could not be found.");
  const method = form.get("method") === "bank_transfer" ? "bank_transfer" : "card";
  const result = await commerceCall<{ payment: StartedPayment }>(`/orders/${orderNumber}/payments`, { method: "POST", body: { method }, ...scope });
  if (!result.ok) return failure(result.error.message);
  const payment = result.data.payment;
  if (payment.authorizationUrl) {
    const url = URL.parse(payment.authorizationUrl);
    // Only ever send the customer to Paystack's own checkout.
    if (!url || url.protocol !== "https:" || !/(^|\.)paystack\.(co|com)$/.test(url.hostname)) return failure("Online payment is not available right now.");
    redirect(url.toString());
  }
  revalidatePath(orderHref(orderNumber));
  if (payment.provider === "bank_transfer") {
    return { status: "transfer", transfer: { reference: payment.reference, amountKobo: payment.amountKobo, bankDetails: payment.bankDetails, instructions: payment.instructions } };
  }
  return { status: "idle" };
}

/** The customer says the transfer was sent. The order stays unpaid until an admin verifies the money arrived. */
export async function submitTransfer(orderNumber: string, _previous: PaymentActionState, form: FormData): Promise<PaymentActionState> {
  const scope = await access(orderNumber);
  const reference = String(form.get("reference") ?? "");
  const narration = String(form.get("narration") ?? "").trim();
  if (!scope || !PAYMENT_REFERENCE.test(reference)) return failure("This payment could not be found.");
  if (narration.length < 3 || narration.length > 140) return failure("Enter the narration or reference you used for the transfer (3–140 characters).");
  const result = await commerceCall(`/payments/${reference}/transfer`, { method: "POST", body: { narration }, ...scope });
  if (!result.ok) return failure(result.error.message);
  revalidatePath(orderHref(orderNumber));
  return { status: "idle" };
}

/** Sandbox gateway only (the API refuses it with Paystack or in production): the customer picks the outcome. */
export async function completeTestPayment(orderNumber: string, form: FormData) {
  const scope = await access(orderNumber);
  const reference = String(form.get("reference") ?? "");
  const outcome = form.get("outcome") === "success" ? "success" : "failed";
  if (scope && PAYMENT_REFERENCE.test(reference)) {
    await commerceCall(`/payments/${reference}/test-complete`, { method: "POST", body: { outcome }, ...scope });
  }
  revalidatePath(orderHref(orderNumber));
}

/** Asks the API to re-check a pending card payment with Paystack. */
export async function recheckPayment(orderNumber: string, form: FormData) {
  const scope = await access(orderNumber);
  const reference = String(form.get("reference") ?? "");
  if (scope && PAYMENT_REFERENCE.test(reference)) await commerceCall(`/payments/${reference}/verify`, { method: "POST", ...scope });
  revalidatePath(orderHref(orderNumber));
}

/** Customers may cancel only unpaid orders; the API releases the reserved stock. */
export async function cancelUnpaidOrder(orderNumber: string) {
  const scope = await access(orderNumber);
  if (scope) await commerceCall(`/orders/${orderNumber}/cancel`, { method: "POST", ...scope });
  revalidatePath(orderHref(orderNumber));
}
