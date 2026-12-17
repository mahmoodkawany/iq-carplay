import { RESOURCES } from '@/lib/resources';
import { can } from '@/lib/auth';
import { guard, Forbidden } from '@/lib/page-guard';
import { createSupabaseServer } from '@/lib/supabase/server';
import { Notice, PageHeader } from '@/components/ui/primitives';
import { ResourceManager, SingletonEditor } from './resource-manager';
import type { OptionMap } from './resource-form';

type Supabase = Awaited<ReturnType<typeof createSupabaseServer>>;

async function loadOptions(supabase: Supabase, resourceKey: string): Promise<OptionMap> {
  const def = RESOURCES[resourceKey]!;
  const map: OptionMap = {};
  await Promise.all(
    def.fields
      .filter((f) => f.optionsFrom)
      .map(async (f) => {
        const src = f.optionsFrom!;
        const { data } = await supabase
          .from(src.table)
          .select(`${src.value}, ${src.label}`)
          .order(src.order ?? src.label, { ascending: true })
          .limit(500);
        map[f.name] = ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
          value: String(r[src.value]),
          label: String(r[src.label]),
        }));
      }),
  );
  return map;
}

/** Full CRUD screen for any resource in lib/resources.ts. */
export async function ResourceScreen({ resourceKey, embedded }: { resourceKey: string; embedded?: boolean }) {
  const def = RESOURCES[resourceKey]!;
  const admin = await guard(def.readPerm);
  if (!admin) return <Forbidden />;
  const canWrite = can(admin, def.writePerm);
  const supabase = await createSupabaseServer();
  const optionMap = await loadOptions(supabase, resourceKey);

  if (def.singleton) {
    const { data, error } = await supabase.from(def.table).select('*').eq('id', true).maybeSingle();
    return (
      <>
        {!embedded ? <PageHeader title={def.title} description={def.description} /> : null}
        {error ? <Notice tone="error">تعذر تحميل الإعدادات: {error.message}</Notice> : null}
        <SingletonEditor resourceKey={resourceKey} row={data as Record<string, unknown> | null} canWrite={canWrite} optionMap={optionMap} />
      </>
    );
  }

  let q = supabase.from(def.table).select('*');
  for (const o of def.order) q = q.order(o.column, { ascending: o.ascending });
  const { data, error } = await q.limit(1000);

  return (
    <>
      {embedded ? (
        <h2 className="mb-3 mt-10 text-lg font-semibold">{def.title}</h2>
      ) : (
        <PageHeader title={def.title} description={def.description} />
      )}
      {error ? (
        <div className="mb-4">
          <Notice tone="error">تعذر تحميل البيانات: {error.message}</Notice>
        </div>
      ) : null}
      <ResourceManager
        resourceKey={resourceKey}
        rows={(data ?? []) as Record<string, unknown>[]}
        canWrite={canWrite}
        optionMap={optionMap}
      />
    </>
  );
}
