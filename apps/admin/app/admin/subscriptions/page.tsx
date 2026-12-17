import Link from 'next/link';
import type { Metadata } from 'next';
import type { SubscriptionStatus } from '@iq-carplay/shared';
import { guard, Forbidden } from '@/lib/page-guard';
import { createSupabaseServer } from '@/lib/supabase/server';
import { daysLeft, fmtDate, fmtNumber, relativeDays, STATUS_META } from '@/lib/format';
import { FilterForm, Pager, safeTerm } from '@/components/admin/list-tools';
import { Code, Empty, Notice, PageHeader, Select, StatusLamp, TD, TH, TR, Table, cn } from '@/components/ui/primitives';

export const metadata: Metadata = { title: 'الاشتراكات' };
const PAGE = 50;

type SP = { q?: string; status?: string; plan?: string; expiring?: string; page?: string };

export default async function SubscriptionsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const admin = await guard('subscriptions.read');
  if (!admin) return <Forbidden />;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const supabase = await createSupabaseServer();

  let q = supabase
    .from('admin_subscribers_overview')
    .select('id, ref_no, full_name, plan_name_ar, effective_status, starts_at, ends_at, active_devices, max_devices, license_public_id, is_trial', { count: 'exact' })
    .not('subscription_id', 'is', null)
    .is('archived_at', null)
    .range((page - 1) * PAGE, page * PAGE - 1);

  if (sp.expiring === '7') {
    q = q.in('effective_status', ['active', 'trial']).lte('ends_at', new Date(Date.now() + 7 * 86_400_000).toISOString()).order('ends_at', { ascending: true });
  } else {
    q = q.order('ends_at', { ascending: true, nullsFirst: false });
  }
  if (sp.status && sp.status in STATUS_META) q = q.eq('effective_status', sp.status);
  if (sp.plan) q = q.eq('plan_id', sp.plan);
  const term = safeTerm(sp.q);
  if (term) q = /^\d{5,7}$/.test(term) ? q.eq('ref_no', Number(term)) : q.or(`full_name.ilike.%${term}%,license_public_id.ilike.%${term.toUpperCase()}%`);

  const [{ data, count, error }, plans] = await Promise.all([
    q,
    supabase.from('subscription_plans').select('id, name_ar').order('sort_order'),
  ]);
  const rows = (data ?? []) as {
    id: string; ref_no: number; full_name: string | null; plan_name_ar: string | null; effective_status: SubscriptionStatus;
    starts_at: string | null; ends_at: string | null; active_devices: number; max_devices: number; license_public_id: string | null;
  }[];

  return (
    <>
      <PageHeader title="الاشتراكات" description="كل اشتراك مع مدته المتبقية. التجديد والإيقاف من ملف المشترك." />
      <div className="mb-4">
        <FilterForm q={sp.q} placeholder="اسم، رقم مشترك، IQ-…">
          <Select name="status" defaultValue={sp.status ?? ''} className="w-40" aria-label="الحالة">
            <option value="">كل الحالات</option>
            {Object.entries(STATUS_META).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
          </Select>
          <Select name="plan" defaultValue={sp.plan ?? ''} className="w-40" aria-label="الخطة">
            <option value="">كل الخطط</option>
            {(plans.data ?? []).map((p) => <option key={p.id} value={p.id}>{p.name_ar}</option>)}
          </Select>
          <Select name="expiring" defaultValue={sp.expiring ?? ''} className="w-48" aria-label="قاربت على الانتهاء">
            <option value="">كل التواريخ</option>
            <option value="7">تنتهي خلال 7 أيام</option>
          </Select>
        </FilterForm>
      </div>
      {error ? <Notice tone="error">{error.message}</Notice> : null}
      <div className="rounded-[var(--radius-panel)] border border-line bg-panel">
        {rows.length === 0 ? <Empty title="لا اشتراكات مطابقة" /> : (
          <>
            <Table>
              <thead>
                <tr><TH>المشترك</TH><TH>الترخيص</TH><TH>الخطة</TH><TH>الحالة</TH><TH>البداية</TH><TH>النهاية</TH><TH>المتبقي</TH><TH>الأجهزة</TH></tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const d = daysLeft(r.ends_at);
                  return (
                    <TR key={r.id}>
                      <TD>
                        <Link href={`/admin/subscribers/${r.id}`} className="font-medium hover:text-cyan">{r.full_name ?? `مشترك ${r.ref_no}`}</Link>
                        <span className="block text-xs text-mute">رقم {r.ref_no}</span>
                      </TD>
                      <TD>{r.license_public_id ? <Code>{r.license_public_id}</Code> : <span className="text-faint">—</span>}</TD>
                      <TD>{r.plan_name_ar}</TD>
                      <TD><StatusLamp status={r.effective_status} /></TD>
                      <TD className="text-mute">{fmtDate(r.starts_at)}</TD>
                      <TD>{fmtDate(r.ends_at)}</TD>
                      <TD className={cn(d !== null && d <= 7 && d >= 0 && 'text-lamp-expired')}>{r.ends_at ? relativeDays(r.ends_at) : '—'}</TD>
                      <TD className="tabular-nums">{fmtNumber(r.active_devices)} / {fmtNumber(r.max_devices)}</TD>
                    </TR>
                  );
                })}
              </tbody>
            </Table>
            <Pager page={page} pageSize={PAGE} total={count ?? 0} params={{ q: sp.q, status: sp.status, plan: sp.plan, expiring: sp.expiring }} />
          </>
        )}
      </div>
    </>
  );
}
