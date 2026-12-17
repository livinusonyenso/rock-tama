"use client";
import { useActionState } from "react";
import { useHydrated } from "@/lib/hydrated";
import type { PaymentActionState } from "@/app/orders/[number]/actions";

type BoundAction = (previous: PaymentActionState, form: FormData) => Promise<PaymentActionState>;
type FormAction = (form: FormData) => Promise<void>;

type Props = {
  totalLabel: string;
  /** The latest payment attempt, if any, as the API reports it. */
  pending: { reference: string; provider: "paystack" | "test" | "bank_transfer"; transferSubmitted: boolean } | null;
  lastFailure: string | null;
  start: BoundAction;
  transfer: BoundAction;
  testComplete: FormAction;
  recheck: FormAction;
  cancel: () => Promise<void>;
};

const button = "focus-ring inline-flex min-h-11 items-center justify-center rounded-button px-5 py-2.5 font-semibold disabled:opacity-60";
const primary = `${button} bg-forest-850 text-on-dark`;
const secondary = `${button} border border-forest-850 text-forest-850`;
const idle: PaymentActionState = { status: "idle" };

/**
 * Payment choices for an unpaid order (D-144). Client island only for pending/error state; every action is a
 * Server Action and the API decides the outcome. Nothing here can mark an order paid.
 */
export function PaymentPanel({ totalLabel, pending, lastFailure, start, transfer, testComplete, recheck, cancel }: Props) {
  const [started, startAction, starting] = useActionState(start, idle);
  const [submitted, transferAction, sending] = useActionState(transfer, idle);
  const hydrated = useHydrated();
  const transferDetails = started.status === "transfer" ? started.transfer : null;
  const transferReference = transferDetails?.reference ?? (pending?.provider === "bank_transfer" ? pending.reference : null);
  const transferReported = pending?.provider === "bank_transfer" && pending.transferSubmitted && pending.reference === transferReference;
  const showTransferForm = transferReference !== null && !transferReported;

  return (
    // Disabled until hydrated: see useHydrated. A fieldset disables every button inside it at once.
    <fieldset disabled={!hydrated} data-payment-panel className="m-0 grid min-w-0 gap-5 border-0 p-0">
      {lastFailure && !pending && <p role="alert" className="rounded-button border border-error/50 bg-white p-3 text-sm text-error">Your last payment attempt did not go through: {lastFailure}. You have not been charged for it.</p>}
      {started.status === "error" && <p role="alert" className="rounded-button border border-error/50 bg-white p-3 text-sm text-error">{started.message}</p>}

      {pending?.provider === "test" && (
        <section data-test-gateway aria-labelledby="test-gateway-heading" className="rounded-card border-2 border-dashed border-gold-700 bg-white p-4">
          <h3 id="test-gateway-heading" className="font-semibold text-gold-800">Test payment: no money is charged</h3>
          <p className="mt-1 text-sm text-ink-700">The real card gateway is not connected yet. Choose what this test payment should do.</p>
          <div className="mt-3 flex flex-wrap gap-3">
            <form action={testComplete}><input type="hidden" name="reference" value={pending.reference} /><button name="outcome" value="success" className={primary}>Simulate successful payment</button></form>
            <form action={testComplete}><input type="hidden" name="reference" value={pending.reference} /><button name="outcome" value="failed" className={secondary}>Simulate failed payment</button></form>
          </div>
        </section>
      )}

      {pending?.provider === "paystack" && (
        <section data-card-pending className="rounded-card border border-line-card bg-white p-4 text-sm">
          <p>We have not received Paystack’s confirmation for payment <strong>{pending.reference}</strong> yet. If money left your account, do not pay again: check again below or contact us with this reference.</p>
          <form action={recheck} className="mt-3"><input type="hidden" name="reference" value={pending.reference} /><button className={secondary}>Check payment status</button></form>
        </section>
      )}

      {pending?.provider === "bank_transfer" && pending.transferSubmitted && (
        <p data-transfer-submitted className="rounded-card border border-line-card bg-white p-4 text-sm">
          Thank you. We are checking your bank transfer for payment <strong>{pending.reference}</strong>. Your order is confirmed only after the money arrives; this page updates by itself.
        </p>
      )}

      {showTransferForm ? (
        <section data-transfer-details aria-labelledby="transfer-heading" className="rounded-card border border-line-card bg-white p-4">
          <h3 id="transfer-heading" className="font-semibold text-ink-900">Pay by bank transfer</h3>
          {transferDetails?.bankDetails ? (
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="font-semibold">Bank</dt><dd>{transferDetails.bankDetails.bankName}</dd>
              <dt className="font-semibold">Account name</dt><dd>{transferDetails.bankDetails.accountName}</dd>
              <dt className="font-semibold">Account number</dt><dd className="font-mono">{transferDetails.bankDetails.accountNumber}</dd>
              <dt className="font-semibold">Amount</dt><dd>{totalLabel}</dd>
              <dt className="font-semibold">Narration</dt><dd className="font-mono break-all">{transferReference}</dd>
            </dl>
          ) : (
            <p className="mt-2 text-sm">Use reference <strong className="font-mono">{transferReference}</strong> as your narration. To see the bank details again, choose bank transfer below.</p>
          )}
          <form action={transferAction} className="mt-4 grid gap-2">
            <input type="hidden" name="reference" value={transferReference ?? ""} />
            <label htmlFor="transfer-narration" className="text-sm font-semibold">Narration or bank reference you used</label>
            <input id="transfer-narration" name="narration" required minLength={3} maxLength={140} defaultValue={transferReference ?? ""} className="min-h-11 rounded-button border border-line-card bg-ivory-50 px-3" />
            {submitted.status === "error" && <p role="alert" className="text-sm text-error">{submitted.message}</p>}
            <button disabled={sending} className={primary}>{sending ? "Sending…" : "I have sent the transfer"}</button>
          </form>
        </section>
      ) : null}

      {!(pending?.provider === "test") && (
        <form action={startAction} className="grid gap-3 sm:grid-cols-2">
          <button name="method" value="card" disabled={starting} className={primary}>{starting ? "Starting payment…" : `Pay ${totalLabel} by card`}</button>
          <button name="method" value="bank_transfer" disabled={starting} className={secondary}>Pay by bank transfer</button>
        </form>
      )}

      <form action={cancel} onSubmit={(event) => { if (!window.confirm("Cancel this order? Reserved stock will be released.")) event.preventDefault(); }}>
        <button className="focus-ring min-h-11 text-sm font-semibold text-error underline underline-offset-4">Cancel this order</button>
      </form>
    </fieldset>
  );
}
