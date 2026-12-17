import Link from 'next/link';
import type { Metadata } from 'next';
import { guard, Forbidden } from '@/lib/page-guard';
import { createSupabaseServer } from '@/lib/supabase/server';
import { fmtDate, fmtDateTime, fmtNumber, RENEWAL_KIND } from '@/lib/format';
import { Pager } from '@/components/admin/list-tools';
import { Button, Empty, Notice, PageHeader, Select, TD, TH, TR, Table } from '@/components/ui/primitives';

export const metadata: Metadata = { title: 'التجديدات' };
const PAGE = 50;
type SP = { kind?: string; page?: string };

export default async function RenewalsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const admin = await guard('subscriptions.read');
  if (!admin) return <Forbidden />;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const supabase = await createSupabaseServer();

  let q = supabase
    .from('subscription_renewals')
    .select('id, kind, days_added, previous_ends_at, new_ends_at, created_at, note, code_id, subscription_plans(name_ar), subscriptions(subscriber_id, subscribers(full_name, ref_no))', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((page - 1) * PAGE, page * PAGE - 1);
  if (sp.kind && sp.kind in RENEWAL_KIND) q = q.eq('kind', sp.kind);
  const { data, count, error } = await q;
  const rows = (data ?? []) as unknown as {
    id: string; kind: string; days_added: number; previous_ends_at: string | null; new_ends_at: string; created_at: string;
    note: string | null; code_id: string | null; subscription_plans: { name_ar: string } | null;
    subscriptions: { subscriber_id: string; subscribers: { full_name: string | null; ref_no: number } | null } | null;
  }[];

  return (
    <>
      <PageHeader title="التجديدات" description="كل تغيير في مدة الاشتراكات: أول تفعيل، تجديد بكود أو من الإدارة، تمديد، وتعديل إداري." />
      <form method="get" className="mb-4 flex gap-2">
        <Select name="kind" defaultValue={sp.kind ?? ''} className="w-48" aria-label="النوع">
          <option value="">كل العمليات</option>
          {Object.entries(RENEWAL_KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Button type="submit">تصفية</Button>
      </form>
      {error ? <Notice tone="error">{error.message}</Notice> : null}
      <div className="rounded-[var(--radius-panel)] border border-line bg-panel">
        {rows.length === 0 ? <Empty title="لا عمليات بعد" /> : (
          <>
            <Table>
              <thead><tr><TH>المشترك</TH><TH>العملية</TH><TH>الخطة</TH><TH>الأيام</TH><TH>كان ينتهي</TH><TH>أصبح ينتهي</TH><TH>المصدر</TH><TH>التاريخ</TH></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <TR key={r.id}>
                    <TD>
                      {r.subscriptions ? (
                        <Link className="font-medium hover:text-cyan" href={`/admin/subscribers/${r.subscriptions.subscriber_id}`}>
                          {r.subscriptions.subscribers?.full_name ?? `مشترك ${r.subscriptions.subscribers?.ref_no ?? ''}`}
                        </Link>
                      ) : '—'}
                    </TD>
                    <TD>{RENEWAL_KIND[r.kind]}{r.note ? <span className="block text-xs text-mute">{r.note}</span> : null}</TD>
                    <TD>{r.subscription_plans?.name_ar ?? '—'}</TD>
                    <TD className="tabular-nums">{r.days_added > 0 ? '+' : ''}{fmtNumber(r.days_added)}</TD>
                    <TD className="text-mute">{fmtDate(r.previous_ends_at)}</TD>
                    <TD>{fmtDate(r.new_ends_at)}</TD>
                    <TD className="text-mute">{r.code_id ? 'كود تفعيل' : 'الإدارة'}</TD>
                    <TD className="text-mute">{fmtDateTime(r.created_at)}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
            <Pager page={page} pageSize={PAGE} total={count ?? 0} params={{ kind: sp.kind }} />
          </>
        )}
      </div>
    </>
  );
}
