import Link from 'next/link';
import type { Metadata } from 'next';
import { can } from '@/lib/auth';
import { guard, Forbidden } from '@/lib/page-guard';
import { createSupabaseServer } from '@/lib/supabase/server';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { FilterForm, Pager, safeTerm } from '@/components/admin/list-tools';
import { Code, Empty, Lamp, Notice, PageHeader, Select, TD, TH, TR, Table, Tag } from '@/components/ui/primitives';
import { BlockDeviceButton } from './block-button';

export const metadata: Metadata = { title: 'إدارة الأجهزة' };
const PAGE = 50;
type SP = { q?: string; filter?: string; page?: string };

export default async function DevicesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const admin = await guard('devices.read');
  if (!admin) return <Forbidden />;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const supabase = await createSupabaseServer();

  let q = supabase
    .from('devices')
    .select(
      'id, platform, manufacturer, model, os_version, app_version, is_blocked, blocked_reason, trial_claimed_at, first_seen_at, last_seen_at, device_sessions(status, licenses(public_id, subscriber_id, subscribers(full_name, ref_no)))',
      { count: 'exact' },
    )
    .order('last_seen_at', { ascending: false })
    .range((page - 1) * PAGE, page * PAGE - 1);
  if (sp.filter === 'blocked') q = q.eq('is_blocked', true);
  if (sp.filter === 'automotive') q = q.eq('platform', 'android_automotive');
  const term = safeTerm(sp.q);
  if (term) q = q.or(`model.ilike.%${term}%,manufacturer.ilike.%${term}%`);

  const { data, count, error } = await q;
  const rows = (data ?? []) as unknown as {
    id: string; platform: string; manufacturer: string | null; model: string | null; os_version: string | null; app_version: string | null;
    is_blocked: boolean; blocked_reason: string | null; trial_claimed_at: string | null; first_seen_at: string; last_seen_at: string;
    device_sessions: { status: string; licenses: { public_id: string; subscriber_id: string; subscribers: { full_name: string | null; ref_no: number } | null } | null }[];
  }[];
  const canManage = can(admin, 'devices.manage');

  return (
    <>
      <PageHeader
        title="إدارة الأجهزة"
        description="كل جهاز فعّل كوداً. يُعرَّف الجهاز ببصمة مشفرة لا تكشف معرّفه الحقيقي. نقل الاشتراك وإعادة التعيين من ملف المشترك."
      />
      <div className="mb-4">
        <FilterForm q={sp.q} placeholder="الطراز أو الشركة المصنّعة">
          <Select name="filter" defaultValue={sp.filter ?? ''} className="w-44" aria-label="تصفية">
            <option value="">كل الأجهزة</option>
            <option value="blocked">المحظورة</option>
            <option value="automotive">Android Automotive</option>
          </Select>
        </FilterForm>
      </div>
      {error ? <Notice tone="error">{error.message}</Notice> : null}
      <div className="rounded-[var(--radius-panel)] border border-line bg-panel">
        {rows.length === 0 ? <Empty title="لا أجهزة بعد">تظهر الأجهزة بعد أول تفعيل من التطبيق.</Empty> : (
          <>
            <Table>
              <thead><tr><TH>الجهاز</TH><TH>الحالة</TH><TH>مرتبط بـ</TH><TH>التطبيق</TH><TH>أول ظهور</TH><TH>آخر ظهور</TH><TH /></tr></thead>
              <tbody>
                {rows.map((d) => {
                  const active = d.device_sessions.find((s) => s.status === 'active');
                  return (
                    <TR key={d.id}>
                      <TD>
                        <span className="font-medium">{[d.manufacturer, d.model].filter(Boolean).join(' ') || 'جهاز Android'}</span>
                        <span className="block text-xs text-mute">
                          Android {d.os_version ?? '—'} {d.platform === 'android_automotive' ? <Tag className="ms-1">Automotive</Tag> : null}
                          {d.trial_claimed_at ? <Tag className="ms-1">استخدم فترة مجانية</Tag> : null}
                        </span>
                      </TD>
                      <TD>
                        {d.is_blocked ? (
                          <>
                            <Lamp color="text-lamp-revoked" label="محظور" />
                            {d.blocked_reason ? <span className="block text-xs text-mute">{d.blocked_reason}</span> : null}
                          </>
                        ) : active ? <Lamp color="text-lamp-active" label="مفعّل" /> : <Lamp color="text-lamp-pending" label={<span className="text-mute">غير مرتبط</span>} />}
                      </TD>
                      <TD>
                        {active?.licenses ? (
                          <Link href={`/admin/subscribers/${active.licenses.subscriber_id}`} className="hover:text-cyan">
                            {active.licenses.subscribers?.full_name ?? `مشترك ${active.licenses.subscribers?.ref_no ?? ''}`}
                            <span className="block text-xs text-mute"><Code>{active.licenses.public_id}</Code></span>
                          </Link>
                        ) : <span className="text-faint">—</span>}
                      </TD>
                      <TD><Code>{d.app_version ?? '—'}</Code></TD>
                      <TD className="text-mute">{fmtDate(d.first_seen_at)}</TD>
                      <TD className="text-mute">{fmtDateTime(d.last_seen_at)}</TD>
                      <TD>{canManage ? <BlockDeviceButton id={d.id} blocked={d.is_blocked} /> : null}</TD>
                    </TR>
                  );
                })}
              </tbody>
            </Table>
            <Pager page={page} pageSize={PAGE} total={count ?? 0} params={{ q: sp.q, filter: sp.filter }} />
          </>
        )}
      </div>
    </>
  );
}
