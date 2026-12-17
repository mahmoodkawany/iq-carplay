/**
 * Phone numbers and support/WhatsApp messages.
 */

/** Normalises Iraqi numbers: 0770 123 4567 / 00964770... / 964770... -> +9647701234567 */
export function normalizePhone(input: string): string | null {
  let s = input.replace(/[\s\-().]/g, '');
  // Arabic-Indic and Eastern Arabic-Indic digits -> ASCII
  s = s.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  s = s.replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  if (s.startsWith('00')) s = `+${s.slice(2)}`;
  if (/^07\d{9}$/.test(s)) s = `+964${s.slice(1)}`;
  else if (/^9647\d{9}$/.test(s)) s = `+${s}`;
  return /^\+?[0-9]{7,15}$/.test(s) ? s : null;
}

export interface SupportMessageVars {
  license_id?: string | null;
  subscriber_ref?: number | string | null;
  subscriber_name?: string | null;
  subscriber_phone?: string | null;
}

/**
 * Fills {license_id}, {subscriber_ref}, {subscriber_name}, {subscriber_phone}.
 * The activation code is deliberately NOT a supported placeholder.
 */
export function buildSupportMessage(template: string, vars: SupportMessageVars): string {
  return template
    .replace(/\{license_id\}/g, vars.license_id ?? '—')
    .replace(/\{subscriber_ref\}/g, vars.subscriber_ref != null ? String(vars.subscriber_ref) : '—')
    .replace(/\{subscriber_name\}/g, vars.subscriber_name ?? '')
    .replace(/\{subscriber_phone\}/g, vars.subscriber_phone ?? '')
    .trim();
}

/** https://wa.me/<digits>?text=<message> */
export function whatsappLink(number: string, message: string): string {
  const digits = number.replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
