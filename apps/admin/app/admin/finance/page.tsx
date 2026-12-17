import Link from 'next/link';
import type { Metadata } from 'next';
import { can } from '@/lib/auth';
import { guard, Forbidden } from '@/lib/page-guard';
import { createSupabaseServer } from '@/lib/supabase/server';
import { fmtDateTime, fmtIQD, fmtNumber, PAYMENT_METHOD, PAYMENT_STATUS } from '@/lib/format';
import { Pager } from '@/components/admin/list-tools';
import { DailyBars } from '@/components/admin/daily-bars';
import { Button, Code, Empty, Lamp, Notice, PageHeader, Panel, Select, TD, TH, TR, Table } from '@/components/ui/primitives';
import { NewPaymentDialog, PaymentStatusButtons } from './tools';

export const metadata: Metadata = { title: 'التقارير المالية' };
const PAGE = 50;
type SP = { status?: string; method?: string; page?: string };

const MONTH_FMT = new Intl.DateTimeFormat('ar-IQ-u-nu-latn', { timeZone: 'Asia/Baghdad', month: 'short', year: '2-digit' });
const KEY_FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad', year: 'numeric', month: '2-digit' });

export default async function FinancePage({ searchParams }: { searchParams: Promise<SP> }) {
  const admin = await guard('payments.read');
  if (!admin) return <Forbidden />;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const supabase = await createSupabaseServer();

  const yearAgo = new Date();
  yearAgo.setMonth(yearAgo.getMonth() - 11, 1);

  let list = supabase
    .from('payments')
    .select('id, amount_iqd, amount_usd, method, status, paid_at, reference, notes, subscriber_id, subscribers(full_name, ref_no), subscription_plans(name_ar)', { count: 'exact' })
    .order('paid_at', { ascending: false })
    .range((page - 1) * PAGE, page * PAGE - 1);
  if (sp.status && sp.status in PAYMENT_STATUS) list = list.eq('status', sp.status);
  if (sp.method && sp.method in PAYMENT_METHOD) list = list.eq('method', sp.method);

  const [{ data, count, error }, yearRes, plans] = await Promise.all([
    list,
    can(admin, 'reports.finance')
      ? supabase.from('payments').select('paid_at, amount_iqd, method, status').gte('paid_at', yearAgo.toISOString()).limit(20000)
      : Promise.resolve({ data: null }),
    supabase.from('subscription_plans').select('id, name_ar, is_trial').eq('is_active', true).order('sort_order'),
  ]);

  // Monthly totals (completed only) and this month's breakdown by method
  let monthly: { day: string; value: number }[] | null = null;
  let thisMonth = { total: 0, count: 0, refunded: 0, byMethod: {} as Record<string, number> };
  if (yearRes.data) {
    const keys: string[] = [];
    const d = new Date(yearAgo);
    for (let i = 0; i < 12; i++) {
      keys.push(KEY_FMT.format(d));
      d.setMonth(d.getMonth() + 1);
    }
    const sums = new Map(keys.map((k) => [k, 0]));
    const currentKey = KEY_FMT.format(new Date());
    for (const p of yearRes.data as { paid_at: string; amount_iqd: number; method: string; status: string }[]) {
      const k = KEY_FMT.format(new Date(p.paid_at));
      if (p.status === 'completed' && sums.has(k)) sums.set(k, sums.get(k)! + Number(p.amount_iqd));
      if (k === currentKey) {
        if (p.status === 'completed') {
          thisMonth.total += Number(p.amount_iqd);
          thisMonth.count += 1;
          thisMonth.byMethod[p.method] = (thisMonth.byMethod[p.method] ?? 0) + Number(p.amount_iqd);
        } else if (p.status === 'refunded') thisMonth.refunded += Number(p.amount_iqd);
      }
    }
    monthly = keys.map((k) => ({ day: MONTH_FMT.format(new Date(`${k}-15T12:00:00Z`)), value: sums.get(k) ?? 0 }));
  }

  const rows = (data ?? []) as unknown as {
    id: string; amount_iqd: number; amount_usd: number | null; method: string; status: string; paid_at: string; reference: string | null;
    subscriber_id: string; subscribers: { full_name: string | null; ref_no: number } | null; subscription_plans: { name_ar: string } | null;
  }[];
  const canWrite = can(admin, 'payments.write');

  return (
    <>
      <PageHeader
        title="التقارير المالية"
        description="الإيرادات = الدفعات المكتملة فقط. الاسترداد والإلغاء يُطرحان ويبقى أثرهما في سجل الدفعة."
        actions={canWrite ? <NewPaymentDialog plans={plans.data ?? []} /> : null}
      />

      {monthly ? (
        <div className="mb-6 grid gap-6 lg:grid-cols-3">
          <Panel title="هذا الشهر">
            <p className="text-3xl font-semibold tabular-nums">{fmtIQD(thisMonth.total)}</p>
            <p className="mt-1 text-sm text-mute">{fmtNumber(thisMonth.count)} دفعة مكتملة، واسترداد {fmtIQD(thisMonth.refunded)}</p>
            <ul className="mt-5 flex flex-col gap-2 border-t border-line pt-4 text-sm">
              {Object.keys(thisMonth.byMethod).length === 0 ? <li className="text-mute">لا دفعات هذا الشهر</li> : null}
              {Object.entries(thisMonth.byMethod).sort((a, b) => b[1] - a[1]).map(([m, v]) => (
                <li key={m} className="flex justify-between"><span className="text-mute">{PAYMENT_METHOD[m]}</span><span className="tabular-nums">{fmtIQD(v)}</span></li>
              ))}
            </ul>
          </Panel>
          <Panel title="الإيرادات الشهرية" description="آخر 12 شهراً، بالدينار العراقي" className="lg:col-span-2">
            <DailyBars data={monthly} unit="د.ع" label="الإيراد" />
          </Panel>
        </div>
      ) : null}

      <form method="get" className="mb-4 flex flex-wrap gap-2">
        <Select name="status" defaultValue={sp.status ?? ''} className="w-40" aria-label="الحالة">
          <option value="">كل الحالات</option>
          {Object.entries(PAYMENT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </Select>
        <Select name="method" defaultValue={sp.method ?? ''} className="w-40" aria-label="الطريقة">
          <option value="">كل الطرق</option>
          {Object.entries(PAYMENT_METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Button type="submit">تصفية</Button>
      </form>
      {error ? <Notice tone="error">{error.message}</Notice> : null}

      <div className="rounded-[var(--radius-panel)] border border-line bg-panel">
        {rows.length === 0 ? <Empty title="لا دفعات مسجلة">سجّل الدفعات النقدية والإلكترونية هنا لتظهر في الإيرادات.</Empty> : (
          <>
            <Table>
              <thead><tr><TH>المبلغ</TH><TH>المشترك</TH><TH>الخطة</TH><TH>الطريقة</TH><TH>الحالة</TH><TH>المرجع</TH><TH>التاريخ</TH><TH /></tr></thead>
              <tbody>
                {rows.map((p) => (
                  <TR key={p.id}>
                    <TD className="font-medium tabular-nums">{fmtIQD(p.amount_iqd)}{p.amount_usd ? <span className="block text-right text-xs text-mute" dir="ltr">${p.amount_usd}</span> : null}</TD>
                    <TD>
                      <Link className="hover:text-cyan" href={`/admin/subscribers/${p.subscriber_id}`}>
                        {p.subscribers?.full_name ?? `مشترك ${p.subscribers?.ref_no ?? ''}`}
                      </Link>
                    </TD>
                    <TD>{p.subscription_plans?.name_ar ?? '—'}</TD>
                    <TD>{PAYMENT_METHOD[p.method]}</TD>
                    <TD><Lamp color={PAYMENT_STATUS[p.status]!.color} label={PAYMENT_STATUS[p.status]!.label} /></TD>
                    <TD>{p.reference ? <Code>{p.reference}</Code> : <span className="text-faint">—</span>}</TD>
                    <TD className="text-mute">{fmtDateTime(p.paid_at)}</TD>
                    <TD>{canWrite && p.status === 'completed' ? <PaymentStatusButtons id={p.id} /> : null}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
            <Pager page={page} pageSize={PAGE} total={count ?? 0} params={{ status: sp.status, method: sp.method }} />
          </>
        )}
      </div>
    </>
  );
}
