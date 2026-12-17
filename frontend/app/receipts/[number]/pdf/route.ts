import { readReceipt, receiptText } from "@/lib/server/commerce-api";
import { textReceiptPdf } from "@/lib/server/payments/receipt-pdf";

type Context = { params: Promise<{ number: string }> };

/** Receipt as a PDF (D-144). Same access as the receipt page: the account's session or the share token. */
export async function GET(request: Request, { params }: Context) {
  const { number } = await params;
  const query = new URL(request.url).searchParams;
  const result = await readReceipt(number, { t: query.get("t"), order: query.get("order") });
  if (!result.ok) return new Response(result.status === 404 ? "Receipt not found." : "Receipts are unavailable right now.", { status: result.status === 404 ? 404 : 503, headers: { "cache-control": "no-store" } });
  const receipt = result.data.receipt;
  const pdf = textReceiptPdf({ heading: receipt.test ? "TEST RECEIPT" : "PAYMENT RECEIPT", body: receiptText(receipt), footer: receipt.receiptNumber });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${receipt.receiptNumber}.pdf"`,
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
