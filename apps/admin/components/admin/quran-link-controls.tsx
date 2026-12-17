'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Link2, Link2Off, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { importReciter, linkReciter } from '@/lib/actions/quran';
import { Button, Select } from '@/components/ui/primitives';

export type OurReciter = { id: string; name_ar: string; name_en: string };

export function LinkControls({
  external,
  linked,
  ours,
  editable,
}: {
  external: { id: number; name_ar: string; name_en: string; style: string | null };
  linked: OurReciter | null;
  ours: OurReciter[];
  editable: boolean;
}) {
  const router = useRouter();
  const [choice, setChoice] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(p: Promise<{ ok: boolean; error?: string; message?: string }>) {
    setBusy(true);
    const r = await p;
    setBusy(false);
    if (!r.ok) toast.error(r.error);
    else toast.success(r.message ?? 'تم');
    router.refresh();
  }

  if (linked) {
    return (
      <div className="flex items-center justify-between gap-2">
        <span className="text-lamp-active">{linked.name_ar}</span>
        {editable ? (
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(linkReciter(linked.id, null))} aria-label={`إلغاء ربط ${linked.name_ar}`}>
            <Link2Off />
          </Button>
        ) : null}
      </div>
    );
  }
  if (!editable) return <span className="text-faint">—</span>;

  return (
    <div className="flex items-center gap-1.5">
      <Select aria-label={`اختر قارئاً لربطه بـ ${external.name_en}`} className="h-8 w-40 text-xs" value={choice} onChange={(e) => setChoice(e.currentTarget.value)}>
        <option value="">اختر قارئاً…</option>
        {ours.map((o) => <option key={o.id} value={o.id}>{o.name_ar}</option>)}
      </Select>
      <Button size="sm" disabled={!choice || busy} onClick={() => run(linkReciter(choice, external.id))}>
        <Link2 /> ربط
      </Button>
      <Button
        size="sm"
        variant="ghost"
        disabled={busy}
        onClick={() => run(importReciter({ external_id: external.id, name_ar: external.name_ar, name_en: external.name_en, style: external.style }))}
        aria-label={`إضافة ${external.name_en} كقارئ جديد`}
        title="إضافة كقارئ جديد"
      >
        <Plus />
      </Button>
    </div>
  );
}
