import Link from 'next/link';
import type { Metadata } from 'next';
import { can } from '@/lib/auth';
import { guard, Forbidden } from '@/lib/page-guard';
import { createSupabaseServer } from '@/lib/supabase/server';
import { CODE_KIND, CODE_STATUS, fmtDate } from '@/lib/format';
import { FilterForm, Pager, safeTerm } from '@/components/admin/list-tools';
import { Code, Empty, Lamp, Notice, PageHeader, Panel, Select, TD, TH, TR, Table } from '@/components/ui/primitives';
import { CodeGenerator, CodeLookup, RevokeCodeButton } from './tools';

export const metadata: Metadata = { title: 'أكواد التفعيل' };
const PAGE = 50;

type SP = { q?: string; status?: string; kind?: string; page?: string };

export default async function CodesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const admin = await guard('codes.read');
  if (!admin) return <Forbidden />;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const supabase = await createSupabaseServer();
  const nowIso = new Date().toISOString();

  let q = supabase
    .from('activation_codes')
    .select(
      'id, code_hint, kind, status, created_at, redeemed_at, unused_expires_at, duration_days, note, exported_at, subscriber_id, plan_id, subscribers(full_name, ref_no), subscription_plans(name_ar)',
      { count: 'exact' },
    )
    .order('created_at', { ascending: false })
    .range((page - 1) * PAGE, page * PAGE - 1);

  if (sp.status === 'expired') q = q.eq('status', 'unused').lt('unused_expires_at', nowIso);
  else if (sp.status === 'unused') q = q.eq('status', 'unused').or(`unused_expires_at.is.null,unused_expires_at.gt.${nowIso}`);
  else if (sp.status === 'redeemed' || sp.status === 'revoked') q = q.eq('status', sp.status);
  if (sp.kind && sp.kind in CODE_KIND) q = q.eq('kind', sp.kind);
  const term = safeTerm(sp.q).toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (term) q = q.eq('code_hint', term.slice(-4));

  const [{ data, count, error }, plans] = await Promise.all([
    q,
    supabase.from('subscription_plans').select('id, name_ar, is_trial, duration_days, is_renewable').eq('is_active', true).order('sort_order'),
  ]);

  const rows = (data ?? []) as unknown as {
    id: string; code_hint: string; kind: string; status: string; created_at: string; redeemed_at: string | null;
    unused_expires_at: string | null; duration_days: number | null; note: string | null; exported_at: string | null;
    subscriber_id: string | null; subscribers: { full_name: string | null; ref_no: number } | null;
    subscription_plans: { name_ar: string } | null;
  }[];

  return (
    <>
      <PageHeader
        title="أكواد التفعيل"
        description="12 رمزاً من الحروف الإنجليزية الكبيرة والأرقام تُولَّد على الخادم. الفترة تبدأ عند أول تفعيل، وليس عند توليد الكود."
      />

      <div className="mb-6 grid gap-6 xl:grid-cols-3">
        {can(admin, 'codes.generate') ? (
          <Panel title="توليد أكواد" className="xl:col-span-2">
            <CodeGenerator plans={plans.data ?? []} canExport={can(admin, 'codes.export')} />
          </Panel>
        ) : null}
        <Panel title="البحث بكود كامل" description="لمعرفة حالة كود يملكه مشترك">
          <CodeLookup />
        </Panel>
      </div>

      <div className="mb-4">
        <FilterForm q={sp.q} placeholder="آخر 4 رموز من الكود">
          <Select name="status" defaultValue={sp.status ?? ''} className="w-40" aria-label="الحالة">
            <option value="">كل الحالات</option>
            <option value="unused">متاح</option>
            <option value="redeemed">مستخدم</option>
            <option value="expired">انتهت صلاحيته</option>
            <option value="revoked">ملغى</option>
          </Select>
          <Select name="kind" defaultValue={sp.kind ?? ''} className="w-40" aria-label="النوع">
            <option value="">كل الأنواع</option>
            {Object.entries(CODE_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </FilterForm>
      </div>
      {error ? <Notice tone="error">{error.message}</Notice> : null}

      <div className="rounded-[var(--radius-panel)] border border-line bg-panel">
        {rows.length === 0 ? (
          <Empty title="لا توجد أكواد مطابقة" />
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <TH>الكود</TH><TH>النوع</TH><TH>الخطة</TH><TH>الحالة</TH><TH>المشترك</TH><TH>أُنشئ</TH><TH>ملاحظة</TH><TH />
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => {
                  const expired = c.status === 'unused' && c.unused_expires_at && new Date(c.unused_expires_at) < new Date();
                  const st = CODE_STATUS[expired ? 'expired' : c.status]!;
                  return (
                    <TR key={c.id}>
                      <TD><Code>••••-••••-{c.code_hint}</Code></TD>
                      <TD>{c.duration_days === 0 ? 'استعادة / نقل' : CODE_KIND[c.kind]}</TD>
                      <TD>{c.subscription_plans?.name_ar ?? '—'}</TD>
                      <TD>
                        <Lamp color={st.color} label={st.label} />
                        {c.status === 'redeemed' ? <span className="block text-xs text-mute">{fmtDate(c.redeemed_at)}</span> : null}
                        {c.status === 'unused' && c.unused_expires_at && !expired ? <span className="block text-xs text-mute">حتى {fmtDate(c.unused_expires_at)}</span> : null}
                      </TD>
                      <TD>
                        {c.subscriber_id ? (
                          <Link href={`/admin/subscribers/${c.subscriber_id}`} className="hover:text-cyan">
                            {c.subscribers?.full_name ?? `مشترك ${c.subscribers?.ref_no ?? ''}`}
                          </Link>
                        ) : <span className="text-faint">غير مخصص</span>}
                      </TD>
                      <TD className="text-mute">{fmtDate(c.created_at)}{c.exported_at ? <span className="block text-xs">صُدّر CSV</span> : null}</TD>
                      <TD className="max-w-[20ch] truncate text-mute">{c.note ?? ''}</TD>
                      <TD>{can(admin, 'codes.revoke') && c.status !== 'revoked' ? <RevokeCodeButton id={c.id} /> : null}</TD>
                    </TR>
                  );
                })}
              </tbody>
            </Table>
            <Pager page={page} pageSize={PAGE} total={count ?? 0} params={{ q: sp.q, status: sp.status, kind: sp.kind }} />
          </>
        )}
      </div>
    </>
  );
}
