/**
 * Text helpers for the Quran section.
 *
 * Translations and tafsirs from Quran Foundation contain light HTML (paragraphs,
 * headings, <sup> footnote markers). The app shows plain text (also read aloud
 * on Android Auto), so tags are removed here. The Quran text itself is never
 * passed through these helpers: it is returned exactly as received.
 */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export function htmlToText(html: string | null | undefined): string {
  if (!html) return '';
  return html
    .replace(/<sup[^>]*>[\s\S]*?<\/sup>/gi, '') // footnote markers
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Search normalization for Arabic, Kurdish (Sorani) and Latin names:
 * removes diacritics and tatweel, unifies alef/hamza/ya/ta-marbuta forms and
 * Kurdish letter variants, maps Arabic-Indic digits, drops the word "سورة".
 */
export function normalizeSearch(input: string): string {
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, '') // harakat, Quranic marks, tatweel
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/[ىیيۍێ]/g, 'ي')
    .replace(/[ةەھ]/g, 'ه')
    .replace(/[ؤۆۇ]/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[كک]/g, 'ك')
    .replace(/ڕ/g, 'ر')
    .replace(/ڵ/g, 'ل')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/(^|\s)(سوره|سورت|surah|sura|surat)(\s|$)/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .trim();
}

/** 0 = no match; higher = better. */
export function matchScore(query: string, ...candidates: (string | null | undefined)[]): number {
  if (!query) return 0;
  let best = 0;
  for (const c of candidates) {
    if (!c) continue;
    const n = normalizeSearch(c);
    if (!n) continue;
    if (n === query) best = Math.max(best, 3);
    else if (n.startsWith(query) || n.replace(/^ال/, '').startsWith(query) || n.replace(/^al/, '').startsWith(query)) best = Math.max(best, 2);
    else if (n.includes(query)) best = Math.max(best, 1);
  }
  return best;
}

const VERSE_KEY = /^(\d{1,3}):(\d{1,3})$/;

/** "2:255" → [2, 255] when valid (surah 1..114, ayah 1..286). */
export function parseVerseKey(key: string | null | undefined): [number, number] | null {
  const m = VERSE_KEY.exec(key ?? '');
  if (!m) return null;
  const c = Number(m[1]);
  const v = Number(m[2]);
  return c >= 1 && c <= 114 && v >= 1 && v <= 286 ? [c, v] : null;
}
