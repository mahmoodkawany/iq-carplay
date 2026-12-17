import { can } from '@/lib/auth';
import { quranClient, quranErrorMessage, quranSetup } from '@/lib/quran';
import { createSupabaseServer } from '@/lib/supabase/server';
import type { AdminContext } from '@/lib/auth';
import type { QuranChapterReciter } from '@iq-carplay/api';
import { Code, Notice, Panel, TD, TH, TR, Table } from '@/components/ui/primitives';
import { LinkControls, type OurReciter } from './quran-link-controls';

/**
 * Lists Quran Foundation chapter reciters and lets admins link them to our
 * reciters. Only linked reciters are offered by the app.
 */
export async function QuranLinker({ admin }: { admin: AdminContext }) {
  const setup = quranSetup();
  if (setup.state !== 'ready') {
    return (
      <Notice tone="warn" className="mb-6">
        لربط القرّاء أضف مفاتيح Quran Foundation في Vercel أولاً (انظر صفحة «إدارة API»). حتى ذلك الحين لا يظهر أي قارئ في التطبيق.
      </Notice>
    );
  }

  const supabase = await createSupabaseServer();
  const { data: ours } = await supabase.from('quran_reciters').select('id, name_ar, name_en, external_id, is_enabled').order('sort_order');
  const ourList = (ours ?? []) as (OurReciter & { external_id: number | null; is_enabled: boolean })[];

  let remote: QuranChapterReciter[] = [];
  let error: string | null = null;
  try {
    remote = await quranClient()!.chapterReciters('ar');
  } catch (e) {
    error = quranErrorMessage(e);
  }

  const linkedCount = ourList.filter((r) => r.is_enabled && r.external_id !== null).length;
  const enabledCount = ourList.filter((r) => r.is_enabled).length;
  const editable = can(admin, 'content.write');

  return (
    <Panel
      className="mb-6"
      title="الربط بـ Quran Foundation"
      description={`${linkedCount} من ${enabledCount} قرّاء مفعّلين مربوطون. القارئ غير المربوط لا يظهر في التطبيق.`}
    >
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : remote.length === 0 ? (
        <Notice>لم يُرجع Quran Foundation أي قارئ سور لهذه المفاتيح.</Notice>
      ) : (
        <div className="max-h-[28rem] overflow-y-auto">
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
              {remote.map((r) => {
                const linked = ourList.find((o) => o.external_id === r.id) ?? null;
                const arabic = r.translated_name?.language_name === 'arabic' ? r.translated_name.name : null;
                return (
                  <TR key={r.id}>
                    <TD><Code>{r.id}</Code></TD>
                    <TD>
                      <span className="font-medium">{arabic ?? r.name}</span>
                      {arabic ? <span className="block text-right text-xs text-mute" dir="ltr">{r.name}</span> : null}
                    </TD>
                    <TD className="text-mute">
                      {[r.qirat?.name, r.style?.name].filter(Boolean).join(' · ') || '—'}
                    </TD>
                    <TD>
                      <LinkControls
                        external={{ id: r.id, name_ar: arabic ?? r.name, name_en: r.name, style: r.style?.name ?? null }}
                        linked={linked}
                        ours={ourList}
                        editable={editable}
                      />
                    </TD>
                  </TR>
                );
              })}
            </tbody>
          </Table>
        </div>
      )}
    </Panel>
  );
}
