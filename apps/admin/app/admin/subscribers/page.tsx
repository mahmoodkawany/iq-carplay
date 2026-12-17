import Link from 'next/link';
import type { Metadata } from 'next';
import type { SubscriptionStatus } from '@iq-carplay/shared';
import { can } from '@/lib/auth';
import { guard, Forbidden } from '@/lib/page-guard';
import { createSupabaseServer } from '@/lib/supabase/server';
import { fmtDate, fmtDateTime, fmtNumber, relativeDays, STATUS_META } from '@/lib/format';
import { FilterForm, Pager, safeTerm } from '@/components/admin/list-tools';
import { Empty, Notice, PageHeader, Select, StatusLamp, TD, TH, TR, Table } from '@/components/ui/primitives';
import { CreateSubscriberDialog } from './create-dialog';

export const metadata: Metadata = { title: 'المشتركين' };
const PAGE = 50;

type SP = { q?: string; status?: string; archived?: string; page?: string };

export default async function SubscribersPage({ searchParams }: { searchParams: Promise<SP> }) {
  const admin = await guard('subscribers.read');
  if (!admin) return <Forbidden />;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const supabase = await createSupabaseServer();

  let query = supabase
    .from('admin_subscribers_overview')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((page - 1) * PAGE, page * PAGE - 1);

  query = sp.archived === '1' ? query.not('archived_at', 'is', null) : query.is('archived_at', null);
  if (sp.status && sp.status in STATUS_META) query = query.eq('effective_status', sp.status);
  const term = safeTerm(sp.q);
  if (term) {
    if (/^\d{5,7}$/.test(term)) query = query.eq('ref_no', Number(term));
    else query = query.or(`full_name.ilike.%${term}%,phone.ilike.%${term}%,license_public_id.ilike.%${term.toUpperCase()}%`);
  }

  const [{ data, count, error }, plansRes] = await Promise.all([
    query,
    supabase.from('subscription_plans').select('id, name_ar, is_trial, is_active, duration_days, max_devices, is_custom').eq('is_active', true).order('sort_order'),
  ]);

  const canCreate = can(admin, 'subscribers.write') && can(admin, 'codes.generate');
  const rows = (data ?? []) as {
    id: string; ref_no: number; full_name: string | null; phone: string | null; plan_name_ar: string | null;
    effective_status: SubscriptionStatus | null; ends_at: string | null; active_devices: number; last_seen_at: string | null;
    max_devices: number | null; created_at: string; license_public_id: string | null;
  }[];

  return (
    <>
      <PageHeader
        title="المشتركين"
        description="ابحث بالاسم أو رقم الهاتف أو رقم المشترك أو معرّف الترخيص."
        actions={canCreate ? <CreateSubscriberDialog plans={plansRes.data ?? []} /> : null}
      />
      <div className="mb-4">
        <FilterForm q={sp.q} placeholder="اسم، هاتف، رقم مشترك، IQ-…">
          <Select name="status" defaultValue={sp.status ?? ''} className="w-44" aria-label="الحالة">
            <option value="">كل الحالات</option>
            {Object.entries(STATUS_META).map(([k, m]) => (
              <option key={k} value={k}>
                {m.label}
              </option>
            ))}
          </Select>
          <Select name="archived" defaultValue={sp.archived ?? ''} className="w-36" aria-label="الأرشيف">
            <option value="">الحاليون</option>
            <option value="1">المؤرشفون</option>
          </Select>
        </FilterForm>
      </div>
      {error ? <Notice tone="error">تعذر تحميل المشتركين: {error.message}</Notice> : null}

      <div className="rounded-[var(--radius-panel)] border border-line bg-panel">
        {rows.length === 0 ? (
          <Empty title="لا يوجد مشتركون مطابقون">
            {canCreate ? 'أضف مشتركاً جديداً وسيُولَّد له كود تفعيل تلقائياً.' : null}
          </Empty>
        ) : (
          <>
            <Table>
              <thead>
                <tr>
                  <TH>رقم المشترك</TH>
                  <TH>الاسم</TH>
                  <TH>الهاتف</TH>
                  <TH>الخطة</TH>
                  <TH>الحالة</TH>
                  <TH>ينتهي</TH>
                  <TH>الأجهزة</TH>
                  <TH>آخر اتصال</TH>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <TR key={r.id}>
                    <TD className="tabular-nums text-mute">{r.ref_no}</TD>
                    <TD>
                      <Link href={`/admin/subscribers/${r.id}`} className="font-medium hover:text-cyan">
                        {r.full_name ?? <span className="text-mute">بدون اسم (تفعيل ذاتي)</span>}
                      </Link>
                    </TD>
                    <TD>
                      <span dir="ltr">{r.phone ?? '—'}</span>
                    </TD>
                    <TD>{r.plan_name_ar ?? <span className="text-faint">—</span>}</TD>
                    <TD>
                      <StatusLamp status={r.effective_status} />
                    </TD>
                    <TD title={fmtDate(r.ends_at)}>{r.ends_at ? relativeDays(r.ends_at) : <span className="text-faint">—</span>}</TD>
                    <TD className="tabular-nums">
                      {fmtNumber(r.active_devices)}
                      <span className="text-faint"> / {fmtNumber(r.max_devices)}</span>
                    </TD>
                    <TD className="text-mute">{fmtDateTime(r.last_seen_at)}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
            <Pager page={page} pageSize={PAGE} total={count ?? 0} params={{ q: sp.q, status: sp.status, archived: sp.archived }} />
          </>
        )}
      </div>
    </>
  );
}
