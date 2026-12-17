import Link from 'next/link';
import type { Metadata } from 'next';
import { can } from '@/lib/auth';
import { guard, Forbidden } from '@/lib/page-guard';
import { createSupabaseServer } from '@/lib/supabase/server';
import { fmtDateTime, STATUS_META } from '@/lib/format';
import { Pager } from '@/components/admin/list-tools';
import { Button, Empty, Lamp, Notice, PageHeader, Select, TD, TH, TR, Table, Tag } from '@/components/ui/primitives';
import { NewNotificationDialog, NotificationRowActions } from './tools';

export const metadata: Metadata = { title: 'الإشعارات' };
const PAGE = 50;
type SP = { status?: string; kind?: string; page?: string };

const N_STATUS: Record<string, { label: string; color: string }> = {
  draft: { label: 'مسودة', color: 'text-lamp-pending' },
  scheduled: { label: 'مجدول', color: 'text-lamp-trial' },
  published: { label: 'منشور', color: 'text-lamp-active' },
  cancelled: { label: 'مسحوب', color: 'text-lamp-pending' },
  failed: { label: 'فشل', color: 'text-lamp-revoked' },
};
const FILTERS: [string, string][] = [['published', 'منشور'], ['scheduled', 'مجدول'], ['draft', 'مسودة'], ['cancelled', 'مسحوب']];

export default async function NotificationsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const admin = await guard('notifications.read');
  if (!admin) return <Forbidden />;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const supabase = await createSupabaseServer();

  let q = supabase
    .from('notifications')
    .select('id, title, body, category, audience, target_statuses, status, scheduled_at, sent_at, stats, last_error, created_at, dedupe_key, target_subscriber_id, subscribers(full_name, ref_no)', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((page - 1) * PAGE, page * PAGE - 1);
  const nowIso = new Date().toISOString();
  if (sp.status === 'published') q = q.in('status', ['scheduled', 'sent']).lte('scheduled_at', nowIso);
  else if (sp.status === 'scheduled') q = q.eq('status', 'scheduled').gt('scheduled_at', nowIso);
  else if (sp.status === 'draft' || sp.status === 'cancelled') q = q.eq('status', sp.status);
  if (sp.kind === 'manual') q = q.is('dedupe_key', null);
  if (sp.kind === 'auto') q = q.not('dedupe_key', 'is', null);

  const { data, count, error } = await q;
  const rows = (data ?? []) as unknown as {
    id: string; title: string; body: string; category: string; audience: string; target_statuses: string[] | null; status: string;
    scheduled_at: string | null; sent_at: string | null; stats: { delivered?: number; failed?: number }; last_error: string | null;
    created_at: string; dedupe_key: string | null; target_subscriber_id: string | null;
    subscribers: { full_name: string | null; ref_no: number } | null;
  }[];

  return (
    <>
      <PageHeader
        title="الإشعارات"
        description="تظهر في صندوق الإشعارات داخل التطبيق، ويعرضها الهاتف كإشعار عند فتح التطبيق أو عند فحصه الدوري (بدون Firebase). تذكيرات انتهاء الاشتراك (7 و3 و1 يوم ويوم الانتهاء) تُنشأ تلقائياً، ويجدولها التطبيق أيضاً على الهاتف من تاريخ الانتهاء."
        actions={can(admin, 'notifications.send') ? <NewNotificationDialog /> : null}
      />
      <form method="get" className="mb-4 flex flex-wrap gap-2">
        <Select name="status" defaultValue={sp.status ?? ''} className="w-40" aria-label="الحالة">
          <option value="">كل الحالات</option>
          {FILTERS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select name="kind" defaultValue={sp.kind ?? ''} className="w-44" aria-label="المصدر">
          <option value="">يدوية وتلقائية</option>
          <option value="manual">يدوية فقط</option>
          <option value="auto">تذكيرات تلقائية</option>
        </Select>
        <Button type="submit">تصفية</Button>
      </form>
      {error ? <Notice tone="error">{error.message}</Notice> : null}
      <div className="rounded-[var(--radius-panel)] border border-line bg-panel">
        {rows.length === 0 ? <Empty title="لا إشعارات بعد" /> : (
          <>
            <Table>
              <thead><tr><TH>الإشعار</TH><TH>الجمهور</TH><TH>الحالة</TH><TH>الموعد</TH><TH /></tr></thead>
              <tbody>
                {rows.map((n) => {
                  const published = (n.status === 'scheduled' || n.status === 'sent') && new Date(n.sent_at ?? n.scheduled_at ?? n.created_at) <= new Date();
                  const st = N_STATUS[published ? 'published' : n.status] ?? N_STATUS.draft!;
                  return (
                    <TR key={n.id}>
                      <TD className="max-w-[38ch]">
                        <span className="font-medium">{n.title}</span>
                        {n.dedupe_key ? <Tag className="ms-2">تلقائي</Tag> : null}
                        <span className="block truncate text-xs text-mute" title={n.body}>{n.body}</span>
                      </TD>
                      <TD>
                        {n.audience === 'all' ? 'كل المشتركين' : null}
                        {n.audience === 'status_segment' ? (n.target_statuses ?? []).map((s) => STATUS_META[s as keyof typeof STATUS_META]?.label ?? s).join('، ') : null}
                        {n.audience === 'subscriber' && n.target_subscriber_id ? (
                          <Link className="hover:text-cyan" href={`/admin/subscribers/${n.target_subscriber_id}`}>
                            {n.subscribers?.full_name ?? `مشترك ${n.subscribers?.ref_no ?? ''}`}
                          </Link>
                        ) : null}
                      </TD>
                      <TD><Lamp color={st.color} label={st.label} />{n.last_error ? <span className="block text-xs text-lamp-revoked">{n.last_error}</span> : null}</TD>
                      <TD className="text-mute">{fmtDateTime(n.sent_at ?? n.scheduled_at ?? n.created_at)}</TD>
                      <TD>{can(admin, 'notifications.send') && !n.dedupe_key ? <NotificationRowActions id={n.id} status={n.status} /> : null}</TD>
                    </TR>
                  );
                })}
              </tbody>
            </Table>
            <Pager page={page} pageSize={PAGE} total={count ?? 0} params={{ status: sp.status, kind: sp.kind }} />
          </>
        )}
      </div>
    </>
  );
}
