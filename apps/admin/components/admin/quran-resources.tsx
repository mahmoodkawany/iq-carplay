import Link from 'next/link';
import { can, type AdminContext } from '@/lib/auth';
import { quranClient, quranErrorMessage } from '@/lib/quran';
import { createSupabaseServer } from '@/lib/supabase/server';
import type { QuranResourceInfo } from '@iq-carplay/api';
import { Notice, Panel } from '@/components/ui/primitives';
import { ResourcesManager, type CatalogItem, type OurResource } from './quran-resources-manager';

const toItem = (r: QuranResourceInfo): CatalogItem => ({
  id: r.id,
  name: r.translated_name?.name && r.translated_name.language_name === 'arabic' ? r.translated_name.name : r.name,
  name_en: r.name,
  author: r.author_name,
  language: (r.language_name || 'arabic').toLowerCase(),
});

/** Which Quran Foundation translations (e.g. Kurdish) and tafsirs the app offers. */
export async function QuranResources({ admin }: { admin: AdminContext }) {
  const supabase = await createSupabaseServer();
  const { data } = await supabase
    .from('quran_resources')
    .select('id, kind, external_id, name, author_name, language, is_enabled, is_default')
    .order('kind')
    .order('sort_order');
  const ours = (data ?? []) as OurResource[];

  const client = await quranClient();
  let translations: CatalogItem[] = [];
  let tafsirs: CatalogItem[] = [];
  let error: string | null = null;
  if (client) {
    const [t, f] = await Promise.allSettled([client.translationsCatalog('ar'), client.tafsirsCatalog('ar')]);
    if (t.status === 'fulfilled') translations = t.value.map(toItem);
    if (f.status === 'fulfilled') tafsirs = f.value.map(toItem);
    const failed = [t, f].find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
    if (failed) error = quranErrorMessage(failed.reason);
  }

  return (
    <Panel
      title="الترجمات والتفاسير"
      description="تظهر الترجمة (مثل الكوردية) تحت كل آية، والتفسير عند الضغط على الآية. النصوص من Quran Foundation ولا تُعدَّل هنا."
    >
      {!client ? (
        <Notice tone="warn" className="mb-4">
          لإضافة ترجمات وتفاسير أضف مفاتيح Quran Foundation من صفحة{' '}
          <Link href="/admin/api" className="text-cyan underline">إدارة API</Link>.
        </Notice>
      ) : error ? (
        <Notice tone="error" className="mb-4">{error}</Notice>
      ) : null}
      <ResourcesManager ours={ours} translations={translations} tafsirs={tafsirs} editable={can(admin, 'content.write')} />
    </Panel>
  );
}
