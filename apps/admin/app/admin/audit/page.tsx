import type { Metadata } from 'next';
import { guard, Forbidden } from '@/lib/page-guard';
import { createSupabaseServer } from '@/lib/supabase/server';
import { fmtDateTime } from '@/lib/format';
import { Pager } from '@/components/admin/list-tools';
import { Button, Empty, Input, Notice, PageHeader, Select, TD, TH, TR, Table, Tag } from '@/components/ui/primitives';

export const metadata: Metadata = { title: 'سجل النشاط' };
const PAGE = 50;
type SP = { entity?: string; action?: string; actor?: string; from?: string; to?: string; page?: string };

const ACTION: Record<string, string> = {
  insert: 'إضافة', update: 'تعديل', delete: 'حذف',
  codes_generated: 'توليد أكواد', codes_exported: 'تصدير أكواد',
};

const ENTITY: Record<string, string> = {
  subscribers: 'المشتركون', subscription_plans: 'الخطط', subscriptions: 'الاشتراكات', licenses: 'التراخيص',
  activation_codes: 'أكواد التفعيل', devices: 'الأجهزة', payments: 'المدفوعات', admins: 'المدراء', roles: 'الأدوار',
  role_permissions: 'صلاحيات الأدوار', app_sections: 'أقسام التطبيق', tv_channels: 'القنوات', channel_categories: 'تصنيفات القنوات',
  youtube_links: 'يوتيوب', websites: 'المواقع', quran_reciters: 'القرّاء', quran_settings: 'إعدادات القرآن',
  radio_stations: 'الراديو', map_locations: 'الخرائط', service_contacts: 'أرقام الخدمات', notifications: 'الإشعارات',
  api_integrations: 'خدمات API', api_credentials: 'بيانات اعتماد API', app_settings: 'إعدادات النظام',
  support_settings: 'إعدادات الدعم', app_versions: 'تحديثات التطبيق',
};

/** Shows only the fields that changed between before and after. */
function diff(before: Record<string, unknown> | null, after: Record<string, unknown> | null) {
  const keys = new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]);
  const out: { key: string; from: unknown; to: unknown }[] = [];
  for (const k of keys) {
    if (k === 'updated_at') continue;
    const a = before?.[k];
    const b = after?.[k];
    if (JSON.stringify(a) !== JSON.stringify(b)) out.push({ key: k, from: a, to: b });
  }
  return out;
}

function show(v: unknown): string {
  if (v === undefined) return '';
  if (v === null) return 'null';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > 120 ? `${s.slice(0, 117)}…` : s;
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<SP> }) {
  const admin = await guard('audit.read');
  if (!admin) return <Forbidden />;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const supabase = await createSupabaseServer();

  let q = supabase
    .from('audit_logs')
    .select('id, created_at, actor_id, actor_type, action, entity_type, entity_id, before, after, details', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range((page - 1) * PAGE, page * PAGE - 1);
  if (sp.entity && /^[a-z_]+$/.test(sp.entity)) q = q.eq('entity_type', sp.entity);
  if (sp.action && /^[a-z_]+$/.test(sp.action)) q = q.eq('action', sp.action);
  if (sp.actor && /^[0-9a-f-]{36}$/.test(sp.actor)) q = q.eq('actor_id', sp.actor);
  if (sp.from && /^\d{4}-\d{2}-\d{2}$/.test(sp.from)) q = q.gte('created_at', `${sp.from}T00:00:00+03:00`);
  if (sp.to && /^\d{4}-\d{2}-\d{2}$/.test(sp.to)) q = q.lte('created_at', `${sp.to}T23:59:59+03:00`);

  const [{ data, count, error }, admins] = await Promise.all([
    q,
    supabase.from('admins').select('id, full_name'),
  ]);
  const names = new Map((admins.data ?? []).map((a) => [a.id as string, a.full_name as string]));
  const rows = (data ?? []) as {
    id: number; created_at: string; actor_id: string | null; actor_type: string; action: string; entity_type: string;
    entity_id: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; details: Record<string, unknown>;
  }[];

  return (
    <>
      <PageHeader title="سجل النشاط" description="كل تغيير يجريه المدراء أو النظام. السجل للقراءة فقط ولا يمكن تعديله أو حذفه." />
      <form method="get" className="mb-4 flex flex-wrap items-end gap-2">
        <Select name="entity" defaultValue={sp.entity ?? ''} className="w-44" aria-label="الجدول">
          <option value="">كل البيانات</option>
          {Object.entries(ENTITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select name="action" defaultValue={sp.action ?? ''} className="w-44" aria-label="العملية">
          <option value="">كل العمليات</option>
          {Object.entries(ACTION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <Select name="actor" defaultValue={sp.actor ?? ''} className="w-44" aria-label="المدير">
          <option value="">كل المدراء</option>
          {[...names.entries()].map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </Select>
        <label className="flex items-center gap-2 text-sm text-mute">من <Input type="date" name="from" defaultValue={sp.from} dir="ltr" className="w-40" /></label>
        <label className="flex items-center gap-2 text-sm text-mute">إلى <Input type="date" name="to" defaultValue={sp.to} dir="ltr" className="w-40" /></label>
        <Button type="submit">تصفية</Button>
      </form>
      {error ? <Notice tone="error">{error.message}</Notice> : null}

      <div className="rounded-[var(--radius-panel)] border border-line bg-panel">
        {rows.length === 0 ? <Empty title="لا سجلات مطابقة" /> : (
          <>
            <Table>
              <thead><tr><TH>الوقت</TH><TH>بواسطة</TH><TH>العملية</TH><TH>على</TH><TH>التفاصيل</TH></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const changes = r.action === 'update' ? diff(r.before, r.after) : [];
                  const extra = Object.entries(r.details ?? {}).filter(([k]) => k !== 'ip');
                  return (
                    <TR key={r.id}>
                      <TD className="whitespace-nowrap text-mute">{fmtDateTime(r.created_at)}</TD>
                      <TD>{r.actor_type === 'system' ? <Tag>النظام</Tag> : names.get(r.actor_id ?? '') ?? <span className="text-faint">—</span>}</TD>
                      <TD>{ACTION[r.action] ?? r.action}</TD>
                      <TD>
                        {ENTITY[r.entity_type] ?? r.entity_type}
                        {r.entity_id ? <span className="block text-right font-mono text-[11px] text-faint" dir="ltr">{r.entity_id.slice(0, 13)}</span> : null}
                      </TD>
                      <TD className="max-w-[48ch]">
                        {changes.length ? (
                          <ul className="flex flex-col gap-0.5 text-xs">
                            {changes.slice(0, 6).map((c) => (
                              <li key={c.key} className="truncate text-right" dir="ltr" title={`${c.key}: ${show(c.from)} → ${show(c.to)}`}>
                                <span className="text-mute">{c.key}:</span> <span className="text-lamp-revoked/90 line-through">{show(c.from)}</span> → <span className="text-lamp-active">{show(c.to)}</span>
                              </li>
                            ))}
                            {changes.length > 6 ? <li className="text-faint">+{changes.length - 6}</li> : null}
                          </ul>
                        ) : extra.length ? (
                          <span className="block truncate text-right text-xs text-mute" dir="ltr" title={JSON.stringify(r.details)}>
                            {extra.map(([k, v]) => `${k}: ${show(v)}`).join(' | ')}
                          </span>
                        ) : r.action === 'insert' || r.action === 'delete' ? (
                          <span className="block truncate text-right text-xs text-mute" dir="ltr">
                            {show((r.after ?? r.before)?.name_ar ?? (r.after ?? r.before)?.full_name ?? (r.after ?? r.before)?.title ?? (r.after ?? r.before)?.key ?? '')}
                          </span>
                        ) : null}
                      </TD>
                    </TR>
                  );
                })}
              </tbody>
            </Table>
            <Pager page={page} pageSize={PAGE} total={count ?? 0} params={{ entity: sp.entity, action: sp.action, actor: sp.actor, from: sp.from, to: sp.to }} />
          </>
        )}
      </div>
    </>
  );
}
