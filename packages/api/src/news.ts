/**
 * Headlines for the spoken news in the car: the latest titles from each website's RSS
 * feed. Only titles (and dates) are used — the phone reads them aloud — never article text.
 */

export interface NewsHeadline {
  title: string;
  published_at: string | null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === '#') {
      const n = code[1] === 'x' || code[1] === 'X' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[code.toLowerCase()] ?? m;
  });
}

function clean(raw: string): string {
  let s = raw.trim();
  const cdata = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(s);
  if (cdata) s = cdata[1]!;
  else s = decodeEntities(s);
  return s
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tag(block: string, name: string): string | null {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(block);
  return m ? clean(m[1]!) : null;
}

/** RSS 2.0 items (or Atom entries), newest first as published, without duplicates. */
export function parseFeed(xml: string, max = 10): NewsHeadline[] {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  const out: NewsHeadline[] = [];
  const seen = new Set<string>();
  for (const b of blocks) {
    const title = tag(b, 'title');
    if (!title || title.length < 4 || seen.has(title)) continue;
    seen.add(title);
    const date = tag(b, 'pubDate') ?? tag(b, 'published') ?? tag(b, 'updated') ?? tag(b, 'dc:date');
    const ms = date ? Date.parse(date) : NaN;
    out.push({ title: title.slice(0, 300), published_at: Number.isFinite(ms) ? new Date(ms).toISOString() : null });
    if (out.length >= max) break;
  }
  return out;
}

const MAX_BYTES = 3_000_000;

/** Fetches feeds with a short per-URL cache (one serverless instance serves many phones). */
export class NewsFeeds {
  private cache = new Map<string, { at: number; items: NewsHeadline[] }>();

  constructor(
    private readonly fetcher: typeof fetch = fetch,
    private readonly ttlMs = 10 * 60_000,
  ) {}

  async headlines(url: string, max = 10): Promise<NewsHeadline[]> {
    const hit = this.cache.get(url);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.items.slice(0, max);
    try {
      const res = await this.fetcher(url, {
        headers: { 'user-agent': 'IQCarPlay/1.0 (+news headlines)', accept: 'application/rss+xml, application/xml, text/xml' },
        signal: AbortSignal.timeout(6000),
        redirect: 'follow',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const items = parseFeed(text.length > MAX_BYTES ? text.slice(0, MAX_BYTES) : text, 20);
      this.cache.set(url, { at: Date.now(), items });
      return items.slice(0, max);
    } catch {
      // keep serving the last good copy while a feed is down
      return hit ? hit.items.slice(0, max) : [];
    }
  }
}
