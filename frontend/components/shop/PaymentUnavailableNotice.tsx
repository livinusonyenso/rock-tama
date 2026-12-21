import { Icon } from "@/components/icons/Icon";
import { contact } from "@/content/contact";
import { whatsappChatHref } from "@/lib/contact";

/**
 * Shown at checkout while online payment is off (D-162: production without a Paystack key). Customers learn
 * before filling in the form that orders are taken by phone or WhatsApp for now.
 */
export function PaymentUnavailableNotice() {
  return (
    <div data-payment-unavailable role="note" className="mb-6 rounded-card border border-gold-700 bg-cream-200 p-4 text-ink-900">
      <p className="font-semibold">Online payment is not available yet.</p>
      <p className="mt-1 text-sm">To order now, call or WhatsApp our team on {contact.phone.display} and we will arrange payment and delivery with you.</p>
      <div className="mt-3 flex flex-wrap gap-3 text-sm font-semibold">
        <a href={whatsappChatHref(contact.whatsapp.number, "Hello ROCK-TAMA, I would like to place an order.")} className="inline-flex min-h-11 items-center gap-2 rounded-button bg-forest-850 px-4 text-on-dark focus-ring"><Icon name="message-circle" className="size-4" />Chat on WhatsApp</a>
        <a href={`tel:${contact.phone.tel}`} className="inline-flex min-h-11 items-center gap-2 rounded-button border border-forest-850 px-4 text-forest-850 focus-ring"><Icon name="phone" className="size-4" />Call {contact.phone.display}</a>
      </div>
    </div>
  );
}
