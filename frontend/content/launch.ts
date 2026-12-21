import { contact } from "./contact";
import { footer } from "./footer";

/**
 * Temporary content that must be replaced before a public launch (D-111): placeholder contact details and
 * "#" social links. Sample testimonials and demo bank details are never rendered (D-161), so they do not
 * block. Read by next.config.ts: strict production launches
 * (DEPLOY_MODE=production) fail while any remain; staging builds warn and stay noindex.
 * Relative imports: next.config.ts loads this file outside the app's path aliases.
 */
export function launchPlaceholders(): string[] {
  const pending: string[] = [];
  if (contact.whatsapp.placeholder) pending.push("WhatsApp number (content/contact.ts)");
  if (contact.email.placeholder) pending.push("contact email (content/contact.ts)");
  const unsetSocials = footer.socials.filter((social) => social.href === "#").map((social) => social.label);
  if (unsetSocials.length > 0) pending.push(`social links ${unsetSocials.join(", ")} (content/footer.ts)`);
  return pending;
}
