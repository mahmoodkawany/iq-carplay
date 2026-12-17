'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, Search, Star, Trash } from 'lucide-react';
import { toast } from 'sonner';
import { addQuranResource, removeQuranResource, setQuranResourceDefault, setQuranResourceEnabled } from '@/lib/actions/quran';
import { Button, Code, Input, Select, Tag, cn } from '@/components/ui/primitives';

export interface OurResource {
  id: string;
  kind: 'translation' | 'tafsir';
  external_id: number;
  name: string;
  author_name: string | null;
  language: string;
  is_enabled: boolean;
  is_default: boolean;
}

export interface CatalogItem {
  id: number;
  name: string;
  name_en: string;
  author: string | null;
  language: string;
}

const LANG_AR: Record<string, string> = {
  kurdish: 'كوردي', arabic: 'عربي', english: 'إنجليزي', turkish: 'تركي', persian: 'فارسي', urdu: 'أردو',
};
const langLabel = (l: string) => LANG_AR[l] ?? l;

function norm(s: string) {
  return s.toLowerCase().replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[إأآ]/g, 'ا').replace(/[ىی]/g, 'ي').replace(/[ةە]/g, 'ه');
}

export function ResourcesManager({
  ours,
  translations,
  tafsirs,
  editable,
}: {
  ours: OurResource[];
  translations: CatalogItem[];
  tafsirs: CatalogItem[];
  editable: boolean;
}) {
  return (
    <div className="grid gap-8 xl:grid-cols-2">
      <Section kind="translation" title="الترجمات" ours={ours.filter((r) => r.kind === 'translation')} catalog={translations} editable={editable} defaultLang="kurdish" />
      <Section kind="tafsir" title="التفاسير" ours={ours.filter((r) => r.kind === 'tafsir')} catalog={tafsirs} editable={editable} defaultLang="arabic" />
    </div>
  );
}

function Section({
  kind,
  title,
  ours,
  catalog,
  editable,
  defaultLang,
}: {
  kind: 'translation' | 'tafsir';
  title: string;
  ours: OurResource[];
  catalog: CatalogItem[];
  editable: boolean;
  defaultLang: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const languages = useMemo(() => [...new Set(catalog.map((c) => c.language))].sort((a, b) => langLabel(a).localeCompare(langLabel(b), 'ar')), [catalog]);
  const [lang, setLang] = useState(languages.includes(defaultLang) ? defaultLang : '');
  const added = new Set(ours.map((o) => o.external_id));
  const shown = useMemo(() => {
    const n = norm(q.trim());
    return catalog
      .filter((c) => !added.has(c.id))
      .filter((c) => !lang || c.language === lang)
      .filter((c) => !n || norm(`${c.name} ${c.name_en} ${c.author ?? ''}`).includes(n) || String(c.id) === q.trim());
  }, [catalog, q, lang, added]);

  async function run(p: Promise<{ ok: boolean; error?: string; message?: string }>) {
    setBusy(true);
    const r = await p;
    setBusy(false);
    if (!r.ok) toast.error(r.error);
    else toast.success(r.message ?? 'تم');
    router.refresh();
  }

  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold">{title} في التطبيق</h3>
      {ours.length === 0 ? (
        <p className="rounded-[var(--radius-control)] border border-dashed border-line px-4 py-5 text-center text-sm text-mute">
          {kind === 'translation' ? 'لا ترجمة بعد. أضف الترجمة الكوردية من القائمة أدناه.' : 'لا تفسير بعد. أضف تفسيراً من القائمة أدناه.'}
        </p>
      ) : (
        <ul className="flex flex-col gap-1.5">
          {ours.map((r) => (
            <li key={r.id} className={cn('flex items-center gap-3 rounded-[var(--radius-control)] border border-line px-3 py-2', !r.is_enabled && 'opacity-60')}>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {r.name} {r.is_default ? <Tag className="ms-1">الافتراضي</Tag> : null}
                </p>
                <p className="truncate text-xs text-mute">
                  {langLabel(r.language)}
                  {r.author_name ? ` · ${r.author_name}` : ''} · <Code>{r.external_id}</Code>
                </p>
              </div>
              {editable ? (
                <div className="flex shrink-0 items-center gap-1">
                  {!r.is_default ? (
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(setQuranResourceDefault(r.id))} aria-label="اجعله الافتراضي" title="اجعله الافتراضي">
                      <Star />
                    </Button>
                  ) : null}
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(setQuranResourceEnabled(r.id, !r.is_enabled))}>
                    {r.is_enabled ? 'تعطيل' : 'تفعيل'}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(removeQuranResource(r.id))} aria-label="حذف" title="حذف">
                    <Trash />
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {editable && catalog.length ? (
        <div className="mt-2 flex flex-col gap-2 rounded-[var(--radius-control)] border border-line bg-asphalt p-3">
          <div className="flex flex-wrap gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
              <Input value={q} onChange={(e) => setQ(e.currentTarget.value)} placeholder="ابحث بالاسم أو المؤلف" aria-label={`بحث في ${title}`} className="ps-9" />
            </div>
            <Select value={lang} onChange={(e) => setLang(e.currentTarget.value)} aria-label="اللغة" className="w-36">
              <option value="">كل اللغات</option>
              {languages.map((l) => <option key={l} value={l}>{langLabel(l)}</option>)}
            </Select>
          </div>
          <ul className="max-h-64 overflow-y-auto">
            {shown.slice(0, 80).map((c) => (
              <li key={c.id} className="flex items-center gap-3 border-b border-line/50 py-2 last:border-0">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm">{c.name}</p>
                  <p className="truncate text-xs text-mute">{langLabel(c.language)}{c.author ? ` · ${c.author}` : ''} · <Code>{c.id}</Code></p>
                </div>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => run(addQuranResource({ kind, external_id: c.id, name: c.name, author_name: c.author, language: c.language }))}
                >
                  <Plus /> إضافة
                </Button>
              </li>
            ))}
            {shown.length === 0 ? <li className="py-4 text-center text-sm text-mute">لا نتائج.</li> : null}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
