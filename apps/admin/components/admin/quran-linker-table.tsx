'use client';

import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { Code, Input, TD, TH, TR, Table } from '@/components/ui/primitives';
import { LinkControls, type OurReciter } from './quran-link-controls';

export interface RemoteReciter {
  id: number;
  name_ar: string;
  name_en: string;
  detail: string;
  style: string | null;
  linkedTo: string | null;
}

/** Same light normalization as the app search (diacritics, alef/ya/ta marbuta). */
function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u0610-\u061a\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/[ىی]/g, 'ي')
    .replace(/[ةە]/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

export function LinkerTable({ rows, ours, editable }: { rows: RemoteReciter[]; ours: OurReciter[]; editable: boolean }) {
  const [q, setQ] = useState('');
  const [onlyLinked, setOnlyLinked] = useState(false);
  const byId = useMemo(() => new Map(ours.map((o) => [o.id, o])), [ours]);
  const shown = useMemo(() => {
    const n = norm(q);
    return rows.filter(
      (r) =>
        (!onlyLinked || r.linkedTo) &&
        (!n || norm(r.name_ar).includes(n) || norm(r.name_en).includes(n) || String(r.id) === q.trim()),
    );
  }, [rows, q, onlyLinked]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-faint" aria-hidden />
          <Input
            value={q}
            onChange={(e) => setQ(e.currentTarget.value)}
            placeholder="ابحث عن قارئ بالعربية أو الإنجليزية أو بالمعرّف"
            aria-label="بحث عن قارئ"
            className="ps-9"
          />
        </div>
        <label className="flex items-center gap-2 text-sm text-mute">
          <input type="checkbox" checked={onlyLinked} onChange={(e) => setOnlyLinked(e.currentTarget.checked)} className="accent-blue" />
          المربوطون فقط
        </label>
        <span className="ms-auto text-xs text-mute">{shown.length} من {rows.length}</span>
      </div>
      <div className="max-h-[32rem] overflow-y-auto">
        <Table>
          <thead>
            <tr>
              <TH>المعرّف</TH>
              <TH>قارئ Quran Foundation</TH>
              <TH>الرواية / النوع</TH>
              <TH>مربوط بـ</TH>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <TR key={r.id}>
                <TD><Code>{r.id}</Code></TD>
                <TD>
                  <span className="font-medium">{r.name_ar}</span>
                  {r.name_ar !== r.name_en ? <span className="block text-right text-xs text-mute" dir="ltr">{r.name_en}</span> : null}
                </TD>
                <TD className="text-mute">{r.detail || '—'}</TD>
                <TD>
                  <LinkControls
                    external={{ id: r.id, name_ar: r.name_ar, name_en: r.name_en, style: r.style }}
                    linked={r.linkedTo ? byId.get(r.linkedTo) ?? null : null}
                    ours={ours}
                    editable={editable}
                  />
                </TD>
              </TR>
            ))}
          </tbody>
        </Table>
        {shown.length === 0 ? <p className="py-6 text-center text-sm text-mute">لا نتائج لـ «{q}».</p> : null}
      </div>
    </div>
  );
}
