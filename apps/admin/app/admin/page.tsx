import Link from 'next/link';
import type { Metadata } from 'next';
import type { SubscriptionStatus } from '@iq-carplay/shared';
import { can } from '@/lib/auth';
import { guard, Forbidden } from '@/lib/page-guard';
import { createSupabaseServer } from '@/lib/supabase/server';
import { fmtDateTime, fmtIQD, fmtNumber, LOG_EVENT, relativeDays, STATUS_META } from '@/lib/format';
import { DailyBars } from '@/components/admin/daily-bars';
import { Empty, Lamp, Notice, PageHeader, Panel, cn } from '@/components/ui/primitives';

export const metadata: Metadata = { title: 'لوحة المعلومات' };

type Stats = {
  subscribers_total: number; active: number; trial: number; expired: number; suspended: number; revoked: number;
  pending_activation: number; expiring_7_days: number; codes_available: number; codes_used: number;
  devices_active: number; revenue_today_iqd: number; revenue_month_iqd: number; renewals_month: number;
  channels_total: number; websites_total: number; radio_total: number;
  api_services: { key: string; name: string; enabled: boolean; status: string; last_checked_at: string | null }[];
};

const ORDER: SubscriptionStatus[] = ['active', 'trial', 'pending_activation', 'expired', 'suspended', 'revoked'];
const BAR_BG: Record<SubscriptionStatus, string> = {
  active: 'bg-lamp-active', trial: 'bg-lamp-trial', pending_activation: 'bg-lamp-pending',
  expired: 'bg-lamp-expired', suspended: 'bg-lamp-suspended', revoked: 'bg-lamp-revoked',
};

function lastDays(n: number) {
  const days: string[] = [];
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad' });
  for (let i = n - 1; i >= 0; i--) days.push(fmt.format(new Date(Date.now() - i * 86_400_000)));
  return days;
}

function bucket(rows: { at: string; value: number }[], days: string[]) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad' });
  const sums = new Map(days.map((d) => [d, 0]));
  for (const r of rows) {
    const d = fmt.format(new Date(r.at));
    if (sums.has(d)) sums.set(d, sums.get(d)! + r.value);
  }
  return days.map((d) => ({ day: d.slice(5).replace('-', '/'), value: sums.get(d) ?? 0 }));
}

export default async function Dashboard() {
  const admin = await guard('dashboard.read');
  if (!admin) return <Forbidden />;
  const supabase = await createSupabaseServer();
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const days = lastDays(30);

  const [statsRes, paymentsRes, logsRes, expiringRes, recentRes] = await Promise.all([
    supabase.rpc('dashboard_stats'),
    can(admin, 'payments.read')
      ? supabase.from('payments').select('paid_at, amount_iqd').eq('status', 'completed').gte('paid_at', since).limit(5000)
      : Promise.resolve({ data: null }),
    can(admin, 'subscriptions.read')
      ? supabase.from('activation_logs').select('created_at').eq('event', 'activated').gte('created_at', since).limit(5000)
      : Promise.resolve({ data: null }),
    can(admin, 'subscribers.read')
      ? supabase
          .from('admin_subscribers_overview')
          .select('id, full_name, ref_no, ends_at, effective_status')
          .in('effective_status', ['active', 'trial'])
          .lte('ends_at', new Date(Date.now() + 7 * 86_400_000).toISOString())
          .order('ends_at', { ascending: true })
          .limit(6)
      : Promise.resolve({ data: null }),
    can(admin, 'subscriptions.read')
      ? supabase
          .from('activation_logs')
          .select('id, created_at, event, subscriber_id, subscribers(full_name, ref_no)')
          .order('created_at', { ascending: false })
          .limit(8)
      : Promise.resolve({ data: null }),
  ]);

  if (statsRes.error || !statsRes.data) {
    return (
      <>
        <PageHeader title="لوحة المعلومات" />
        <Notice tone="error">تعذر تحميل الإحصائيات: {statsRes.error?.message}</Notice>
      </>
    );
  }
  const s = statsRes.data as Stats;
  const total = ORDER.reduce((acc, k) => acc + Number(s[k as keyof Stats] ?? 0), 0);

  const revenue = paymentsRes.data
    ? bucket((paymentsRes.data as { paid_at: string; amount_iqd: number }[]).map((p) => ({ at: p.paid_at, value: Number(p.amount_iqd) })), days)
    : null;
  const activations = logsRes.data
    ? bucket((logsRes.data as { created_at: string }[]).map((l) => ({ at: l.created_at, value: 1 })), days)
    : null;

  return (
    <>
      <PageHeader title="لوحة المعلومات" description="أرقام حقيقية من قاعدة البيانات بتوقيت بغداد. الإيرادات من الدفعات المكتملة فقط." />

      {/* Instrument cluster: subscription states as warning lamps */}
      <Panel className="mb-6" bodyClassName="p-6">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="text-sm text-mute">المشتركون</p>
            <p className="text-4xl font-semibold tabular-nums">{fmtNumber(s.subscribers_total)}</p>
          </div>
          <div className="flex flex-wrap gap-x-8 gap-y-3 text-sm">
            <div>
              <p className="text-mute">إيرادات اليوم</p>
              <p className="text-lg font-semibold">{fmtIQD(s.revenue_today_iqd)}</p>
            </div>
            <div>
              <p className="text-mute">إيرادات الشهر</p>
              <p className="text-lg font-semibold">{fmtIQD(s.revenue_month_iqd)}</p>
            </div>
            <div>
              <p className="text-mute">تجديدات الشهر</p>
              <p className="text-lg font-semibold">{fmtNumber(s.renewals_month)}</p>
            </div>
          </div>
        </div>

        <div className="mt-6 flex h-3 w-full gap-0.5 overflow-hidden rounded-full bg-panel-2" aria-hidden>
          {total > 0
            ? ORDER.map((k) => {
                const v = Number(s[k as keyof Stats] ?? 0);
                return v > 0 ? <div key={k} className={cn('h-full', BAR_BG[k])} style={{ width: `${(v / total) * 100}%` }} /> : null;
              })
            : null}
        </div>
        <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {ORDER.map((k) => (
            <li key={k}>
              <Link href={`/admin/subscribers?status=${k}`} className="group flex flex-col gap-1 rounded-md p-1 hover:bg-panel-2/60">
                <Lamp color={STATUS_META[k].color} label={<span className="text-sm text-mute group-hover:text-ink">{STATUS_META[k].label}</span>} />
                <span className="ps-[1.125rem] text-xl font-semibold tabular-nums">{fmtNumber(Number(s[k as keyof Stats] ?? 0))}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Panel>

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        {revenue ? (
          <Panel title="الإيرادات اليومية" description="آخر 30 يوماً، بالدينار العراقي">
            <DailyBars data={revenue} unit="د.ع" label="الإيراد" />
          </Panel>
        ) : null}
        {activations ? (
          <Panel title="التفعيلات الجديدة" description="آخر 30 يوماً">
            <DailyBars data={activations} label="تفعيلات" />
          </Panel>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="تنتهي خلال 7 أيام" description={`${fmtNumber(s.expiring_7_days)} اشتراك`} bodyClassName="p-0">
          {expiringRes.data && (expiringRes.data as unknown[]).length ? (
            <ul className="divide-y divide-line/60">
              {(expiringRes.data as { id: string; full_name: string | null; ref_no: number; ends_at: string; effective_status: SubscriptionStatus }[]).map((r) => (
                <li key={r.id}>
                  <Link href={`/admin/subscribers/${r.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-panel-2/60">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{r.full_name ?? `مشترك ${r.ref_no}`}</span>
                      <span className="text-xs text-mute">رقم {r.ref_no}</span>
                    </span>
                    <span className="text-sm text-lamp-expired">{relativeDays(r.ends_at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="لا اشتراكات قريبة من الانتهاء" />
          )}
        </Panel>

        <Panel title="آخر النشاطات" bodyClassName="p-0">
          {recentRes.data && (recentRes.data as unknown[]).length ? (
            <ul className="divide-y divide-line/60">
              {(recentRes.data as unknown as { id: number; created_at: string; event: string; subscriber_id: string | null; subscribers: { full_name: string | null; ref_no: number } | null }[]).map((l) => (
                <li key={l.id} className="flex items-center justify-between gap-3 px-5 py-3 text-sm">
                  <span className="min-w-0">
                    <span className="block font-medium">{LOG_EVENT[l.event] ?? l.event}</span>
                    {l.subscriber_id ? (
                      <Link href={`/admin/subscribers/${l.subscriber_id}`} className="text-xs text-mute hover:text-cyan">
                        {l.subscribers?.full_name ?? `مشترك ${l.subscribers?.ref_no ?? ''}`}
                      </Link>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-xs text-mute">{fmtDateTime(l.created_at)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="لا نشاط بعد">يظهر هنا كل تفعيل وتجديد وإجراء إداري.</Empty>
          )}
        </Panel>

        <Panel title="النظام">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <dt className="text-mute">أكواد متاحة</dt>
            <dd className="text-end font-medium tabular-nums">{fmtNumber(s.codes_available)}</dd>
            <dt className="text-mute">أكواد مستخدمة</dt>
            <dd className="text-end font-medium tabular-nums">{fmtNumber(s.codes_used)}</dd>
            <dt className="text-mute">أجهزة نشطة</dt>
            <dd className="text-end font-medium tabular-nums">{fmtNumber(s.devices_active)}</dd>
            <dt className="text-mute">قنوات</dt>
            <dd className="text-end font-medium tabular-nums">{fmtNumber(s.channels_total)}</dd>
            <dt className="text-mute">مواقع</dt>
            <dd className="text-end font-medium tabular-nums">{fmtNumber(s.websites_total)}</dd>
            <dt className="text-mute">محطات راديو</dt>
            <dd className="text-end font-medium tabular-nums">{fmtNumber(s.radio_total)}</dd>
          </dl>
          <div className="mt-5 border-t border-line pt-4">
            <p className="mb-2 text-sm text-mute">خدمات API</p>
            <ul className="flex flex-col gap-2 text-sm">
              {s.api_services.map((a) => (
                <li key={a.key} className="flex items-center justify-between">
                  <span>{a.name}</span>
                  {!a.enabled ? (
                    <Lamp color="text-lamp-pending" label={<span className="text-mute">معطّلة</span>} />
                  ) : a.status === 'ok' ? (
                    <Lamp color="text-lamp-active" label="تعمل" />
                  ) : a.status === 'error' ? (
                    <Lamp color="text-lamp-revoked" label="خطأ" />
                  ) : (
                    <Lamp color="text-lamp-expired" label="لم تُختبر" />
                  )}
                </li>
              ))}
            </ul>
          </div>
        </Panel>
      </div>
    </>
  );
}
