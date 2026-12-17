import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { SubscriptionStatus } from '@iq-carplay/shared';
import { can } from '@/lib/auth';
import { guard, Forbidden } from '@/lib/page-guard';
import { createSupabaseServer } from '@/lib/supabase/server';
import {
  CODE_KIND, CODE_STATUS, fmtDate, fmtDateTime, fmtIQD, fmtNumber, LOG_EVENT, PAYMENT_METHOD, PAYMENT_STATUS,
  relativeDays, RENEWAL_KIND,
} from '@/lib/format';
import { Code, Empty, Lamp, PageHeader, Panel, StatusLamp, TD, TH, TR, Table, Tag } from '@/components/ui/primitives';
import {
  ArchiveButton, DeviceButtons, EditSubscriberDialog, PaymentDialog, PeriodDialog, StateButtons, SubscriberCodeDialog,
} from './controls';

export const metadata: Metadata = { title: 'ملف المشترك' };

type Overview = {
  id: string; ref_no: number; full_name: string | null; phone: string | null; email: string | null; governorate: string | null;
  source: string; archived_at: string | null; created_at: string; subscription_id: string | null; plan_id: string | null;
  plan_name_ar: string | null; is_trial: boolean | null; starts_at: string | null; ends_at: string | null; max_devices: number | null;
  license_id: string | null; license_public_id: string | null; license_status: string | null;
  effective_status: SubscriptionStatus | null; active_devices: number; last_seen_at: string | null;
};

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-mute">{label}</dt>
      <dd className="mt-0.5 text-sm">{children}</dd>
    </div>
  );
}

export default async function SubscriberPage({ params }: { params: Promise<{ id: string }> }) {
  const admin = await guard('subscribers.read');
  if (!admin) return <Forbidden />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createSupabaseServer();
  const path = `/admin/subscribers/${id}`;

  const { data: o } = await supabase.from('admin_subscribers_overview').select('*').eq('id', id).maybeSingle<Overview>();
  if (!o) notFound();

  const [subRow, extra, sessions, codes, renewals, payments, logs, plans] = await Promise.all([
    o.subscription_id
      ? supabase.from('subscriptions').select('suspended_reason, revoked_reason').eq('id', o.subscription_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from('subscribers').select('admin_notes, trial_used_at').eq('id', id).maybeSingle(),
    o.license_id && can(admin, 'devices.read')
      ? supabase
          .from('device_sessions')
          .select('id, device_id, status, app_version, created_at, last_seen_at, revoked_at, revoked_reason, devices(model, manufacturer, os_version, platform, is_blocked)')
          .eq('license_id', o.license_id)
          .order('created_at', { ascending: false })
          .limit(20)
      : Promise.resolve({ data: null }),
    can(admin, 'codes.read')
      ? supabase
          .from('activation_codes')
          .select('id, code_hint, kind, status, created_at, redeemed_at, unused_expires_at, duration_days, plan_id')
          .eq('subscriber_id', id)
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: null }),
    o.subscription_id && can(admin, 'subscriptions.read')
      ? supabase
          .from('subscription_renewals')
          .select('id, kind, days_added, previous_ends_at, new_ends_at, created_at, note')
          .eq('subscription_id', o.subscription_id)
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: null }),
    can(admin, 'payments.read')
      ? supabase.from('payments').select('id, amount_iqd, method, status, paid_at, reference').eq('subscriber_id', id).order('paid_at', { ascending: false })
      : Promise.resolve({ data: null }),
    can(admin, 'subscriptions.read')
      ? supabase.from('activation_logs').select('id, event, created_at, details').eq('subscriber_id', id).order('created_at', { ascending: false }).limit(30)
      : Promise.resolve({ data: null }),
    supabase.from('subscription_plans').select('id, name_ar, is_trial, duration_days, is_renewable').eq('is_active', true).order('sort_order'),
  ]);

  const planList = plans.data ?? [];
  const canManage = can(admin, 'subscriptions.manage');
  const canDevices = can(admin, 'devices.manage');
  const started = Boolean(o.starts_at);
  const reason = (subRow.data as { suspended_reason?: string; revoked_reason?: string } | null);

  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            {o.full_name ?? `مشترك ${o.ref_no}`}
            <StatusLamp status={o.effective_status} />
          </span>
        }
        description={
          <>
            رقم المشترك {o.ref_no}
            {o.license_public_id ? (
              <>
                {'، '}معرّف الترخيص <Code>{o.license_public_id}</Code>
              </>
            ) : null}
          </>
        }
        actions={
          <>
            {can(admin, 'subscribers.write') ? (
              <>
                <EditSubscriberDialog
                  id={id}
                  initial={{
                    full_name: o.full_name ?? '', phone: o.phone ?? '', email: o.email ?? '',
                    governorate: o.governorate ?? '', admin_notes: (extra.data as { admin_notes?: string } | null)?.admin_notes ?? '',
                  }}
                />
                <ArchiveButton id={id} archived={Boolean(o.archived_at)} />
              </>
            ) : null}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        <Panel title="الاشتراك" className="lg:col-span-2"
          actions={
            o.subscription_id && canManage ? (
              <div className="flex flex-wrap gap-2">
                {started && o.license_status !== 'revoked' ? (
                  <PeriodDialog subscriptionId={o.subscription_id} subscriberId={id} plans={planList} currentPlanId={o.plan_id ?? ''} />
                ) : null}
                <StateButtons subscriptionId={o.subscription_id} subscriberId={id} licenseStatus={o.license_status} isSuper={admin.isSuper} />
              </div>
            ) : null
          }
        >
          {o.subscription_id ? (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
              <Detail label="الخطة">{o.plan_name_ar}{o.is_trial ? <Tag className="ms-2">تجريبي</Tag> : null}</Detail>
              <Detail label="بداية الاشتراك">{started ? fmtDateTime(o.starts_at) : 'يبدأ عند التفعيل'}</Detail>
              <Detail label="نهاية الاشتراك">
                {o.ends_at ? (
                  <>
                    {fmtDateTime(o.ends_at)} <span className="text-mute">({relativeDays(o.ends_at)})</span>
                  </>
                ) : '—'}
              </Detail>
              <Detail label="الأجهزة">{fmtNumber(o.active_devices)} من {fmtNumber(o.max_devices)}</Detail>
              <Detail label="آخر اتصال">{fmtDateTime(o.last_seen_at)}</Detail>
              <Detail label="الفترة المجانية">
                {(extra.data as { trial_used_at?: string } | null)?.trial_used_at ? `استُخدمت ${fmtDate((extra.data as { trial_used_at: string }).trial_used_at)}` : 'لم تُستخدم'}
              </Detail>
              {reason?.suspended_reason && o.license_status === 'suspended' ? <Detail label="سبب الإيقاف">{reason.suspended_reason}</Detail> : null}
              {reason?.revoked_reason && o.license_status === 'revoked' ? <Detail label="سبب الإلغاء">{reason.revoked_reason}</Detail> : null}
            </dl>
          ) : (
            <Empty title="لا يوجد اشتراك">ولّد كوداً لهذا المشترك ليبدأ الاشتراك عند التفعيل.</Empty>
          )}
        </Panel>

        <Panel title="بيانات المشترك">
          <dl className="grid gap-4">
            <Detail label="الهاتف"><span dir="ltr">{o.phone ?? '—'}</span></Detail>
            <Detail label="البريد">{o.email ?? '—'}</Detail>
            <Detail label="المحافظة">{o.governorate ?? '—'}</Detail>
            <Detail label="أُضيف">{fmtDate(o.created_at)} {o.source === 'self_activation' ? <Tag className="ms-1">تفعيل ذاتي</Tag> : null}</Detail>
            {(extra.data as { admin_notes?: string } | null)?.admin_notes ? (
              <Detail label="ملاحظات"><span className="whitespace-pre-wrap">{(extra.data as { admin_notes: string }).admin_notes}</span></Detail>
            ) : null}
          </dl>
        </Panel>
      </div>

      {sessions.data ? (
        <Panel title="الأجهزة" className="mt-6" bodyClassName="p-0"
          description="الجهاز النشط مرتبط بالترخيص. النقل يحرر مكانه ليُفعَّل نفس الكود على جهاز جديد.">
          {(sessions.data as unknown[]).length === 0 ? (
            <Empty title="لم يُفعَّل على أي جهاز بعد" />
          ) : (
            <Table>
              <thead><tr><TH>الجهاز</TH><TH>الحالة</TH><TH>إصدار التطبيق</TH><TH>منذ</TH><TH>آخر اتصال</TH><TH /></tr></thead>
              <tbody>
                {(sessions.data as unknown as {
                  id: string; device_id: string; status: string; app_version: string | null; created_at: string; last_seen_at: string;
                  revoked_reason: string | null;
                  devices: { model: string | null; manufacturer: string | null; os_version: string | null; platform: string; is_blocked: boolean } | null;
                }[]).map((s) => (
                  <TR key={s.id}>
                    <TD>
                      <span className="font-medium">{[s.devices?.manufacturer, s.devices?.model].filter(Boolean).join(' ') || 'جهاز Android'}</span>
                      <span className="block text-xs text-mute">
                        Android {s.devices?.os_version ?? '—'}{s.devices?.platform === 'android_automotive' ? '، Automotive' : ''}
                      </span>
                    </TD>
                    <TD>
                      {s.devices?.is_blocked ? <Lamp color="text-lamp-revoked" label="محظور" />
                        : s.status === 'active' ? <Lamp color="text-lamp-active" label="نشط" />
                        : <Lamp color="text-lamp-pending" label={<span className="text-mute">منتهية ({s.revoked_reason ?? s.status})</span>} />}
                    </TD>
                    <TD><Code>{s.app_version ?? '—'}</Code></TD>
                    <TD className="text-mute">{fmtDate(s.created_at)}</TD>
                    <TD className="text-mute">{fmtDateTime(s.last_seen_at)}</TD>
                    <TD>
                      {s.status === 'active' && o.license_id ? (
                        <DeviceButtons licenseId={o.license_id} deviceId={s.device_id} path={path} blocked={Boolean(s.devices?.is_blocked)} canManage={canDevices} />
                      ) : null}
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          )}
        </Panel>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {codes.data ? (
          <Panel title="أكواد التفعيل" bodyClassName="p-0"
            actions={can(admin, 'codes.generate') && !o.archived_at ? <SubscriberCodeDialog subscriberId={id} plans={planList} started={started} /> : null}>
            {(codes.data as unknown[]).length === 0 ? <Empty title="لا أكواد" /> : (
              <Table>
                <thead><tr><TH>الكود</TH><TH>النوع</TH><TH>الحالة</TH><TH>أُنشئ</TH></tr></thead>
                <tbody>
                  {(codes.data as { id: string; code_hint: string; kind: string; status: string; created_at: string; redeemed_at: string | null; unused_expires_at: string | null; duration_days: number | null }[]).map((c) => {
                    const expired = c.status === 'unused' && c.unused_expires_at && new Date(c.unused_expires_at) < new Date();
                    const st = CODE_STATUS[expired ? 'expired' : c.status]!;
                    return (
                      <TR key={c.id}>
                        <TD><Code>••••-••••-{c.code_hint}</Code></TD>
                        <TD>{c.duration_days === 0 ? 'استعادة / نقل' : CODE_KIND[c.kind]}</TD>
                        <TD><Lamp color={st.color} label={st.label} /></TD>
                        <TD className="text-mute">{fmtDate(c.created_at)}</TD>
                      </TR>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Panel>
        ) : null}

        {payments.data ? (
          <Panel title="المدفوعات" bodyClassName="p-0"
            actions={can(admin, 'payments.write') ? <PaymentDialog subscriberId={id} plans={planList} path={path} /> : null}>
            {(payments.data as unknown[]).length === 0 ? <Empty title="لا مدفوعات مسجلة" /> : (
              <Table>
                <thead><tr><TH>المبلغ</TH><TH>الطريقة</TH><TH>الحالة</TH><TH>التاريخ</TH></tr></thead>
                <tbody>
                  {(payments.data as { id: string; amount_iqd: number; method: string; status: string; paid_at: string }[]).map((p) => (
                    <TR key={p.id}>
                      <TD className="font-medium">{fmtIQD(p.amount_iqd)}</TD>
                      <TD>{PAYMENT_METHOD[p.method]}</TD>
                      <TD><Lamp color={PAYMENT_STATUS[p.status]!.color} label={PAYMENT_STATUS[p.status]!.label} /></TD>
                      <TD className="text-mute">{fmtDate(p.paid_at)}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            )}
          </Panel>
        ) : null}

        {renewals.data ? (
          <Panel title="سجل الاشتراك" bodyClassName="p-0">
            {(renewals.data as unknown[]).length === 0 ? <Empty title="لم يُفعَّل بعد" /> : (
              <Table>
                <thead><tr><TH>العملية</TH><TH>الأيام</TH><TH>الانتهاء الجديد</TH><TH>التاريخ</TH></tr></thead>
                <tbody>
                  {(renewals.data as { id: string; kind: string; days_added: number; new_ends_at: string; created_at: string; note: string | null }[]).map((r) => (
                    <TR key={r.id}>
                      <TD>{RENEWAL_KIND[r.kind]}{r.note ? <span className="block text-xs text-mute">{r.note}</span> : null}</TD>
                      <TD className="tabular-nums">{r.days_added > 0 ? '+' : ''}{fmtNumber(r.days_added)}</TD>
                      <TD>{fmtDate(r.new_ends_at)}</TD>
                      <TD className="text-mute">{fmtDate(r.created_at)}</TD>
                    </TR>
                  ))}
                </tbody>
              </Table>
            )}
          </Panel>
        ) : null}

        {logs.data ? (
          <Panel title="سجل النشاط" bodyClassName="p-0">
            {(logs.data as unknown[]).length === 0 ? <Empty title="لا نشاط بعد" /> : (
              <ul className="divide-y divide-line/60">
                {(logs.data as { id: number; event: string; created_at: string }[]).map((l) => (
                  <li key={l.id} className="flex items-center justify-between px-5 py-2.5 text-sm">
                    <span>{LOG_EVENT[l.event] ?? l.event}</span>
                    <span className="text-xs text-mute">{fmtDateTime(l.created_at)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        ) : null}
      </div>
      <p className="mt-6 text-sm">
        <Link href="/admin/subscribers" className="text-mute hover:text-cyan">العودة إلى قائمة المشتركين</Link>
      </p>
    </>
  );
}
