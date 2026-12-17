/** https only; exact host or a subdomain of an allowed host ("*.example.com" is accepted too). */
export function hostAllowed(url: string, allowed: string[]): boolean {
  let host: string;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:') return false;
    host = u.hostname.toLowerCase();
  } catch {
    return false;
  }
  return allowed.some((a) => {
    const h = a.trim().toLowerCase().replace(/^\*\./, '');
    return !!h && (host === h || host.endsWith(`.${h}`));
  });
}
