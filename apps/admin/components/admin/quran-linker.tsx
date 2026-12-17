import Link from 'next/link';
import { can, type AdminContext } from '@/lib/auth';
import { quranClient, quranErrorMessage } from '@/lib/quran';
import { createSupabaseServer } from '@/lib/supabase/server';
import type { QuranChapterReciter } from '@iq-carplay/api';
import { Notice, Panel } from '@/components/ui/primitives';
import { LinkerTable, type RemoteReciter } from './quran-linker-table';
import type { OurReciter } from './quran-link-controls';

/**
 * Lists Quran Foundation chapter reciters (searchable) and lets admins link
 * them to our reciters. Only linked reciters are offered by the app.
 */
export async function QuranLinker({ admin }: { admin: AdminContext }) {
  const client = await quranClient();
  if (!client) {
    return (
      <Notice tone="warn">
        لربط القرّاء أضف مفاتيح Quran Foundation أولاً من صفحة{' '}
        <Link href="/admin/api" className="text-cyan underline">إدارة API</Link>. حتى ذلك الحين لا يظهر أي قارئ في التطبيق.
      </Notice>
    );
  }

  const supabase = await createSupabaseServer();
  const { data: ours } = await supabase.from('quran_reciters').select('id, name_ar, name_en, external_id, is_enabled').order('sort_order');
  const ourList = (ours ?? []) as (OurReciter & { external_id: number | null; is_enabled: boolean })[];

  let remote: QuranChapterReciter[] = [];
  let error: string | null = null;
  try {
    remote = await client.chapterReciters('ar');
  } catch (e) {
    error = quranErrorMessage(e);
  }

  const rows: RemoteReciter[] = remote.map((r) => {
    const arabic = r.translated_name?.language_name === 'arabic' ? r.translated_name.name : null;
    return {
      id: r.id,
      name_ar: arabic ?? r.name,
      name_en: r.name,
      detail: [r.qirat?.name, r.style?.name].filter(Boolean).join(' · '),
      style: r.style?.name ?? null,
      linkedTo: ourList.find((o) => o.external_id === r.id)?.id ?? null,
    };
  });

  const linkedCount = ourList.filter((r) => r.is_enabled && r.external_id !== null).length;
  const enabledCount = ourList.filter((r) => r.is_enabled).length;

  return (
    <Panel
      title="الربط بـ Quran Foundation"
      description={`${linkedCount} من ${enabledCount} قرّاء مفعّلين مربوطون. القارئ غير المربوط لا يظهر في التطبيق.`}
    >
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : rows.length === 0 ? (
        <Notice>لم يُرجع Quran Foundation أي قارئ سور لهذه المفاتيح.</Notice>
      ) : (
        <LinkerTable rows={rows} ours={ourList} editable={can(admin, 'content.write')} />
      )}
    </Panel>
  );
}
