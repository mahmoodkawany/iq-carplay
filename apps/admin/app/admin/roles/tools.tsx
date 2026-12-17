'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import { addAdmin, setRolePermissions, updateAdmin } from '@/lib/actions/admin';
import { Dialog } from '@/components/ui/dialog';
import { Button, Code, Field, Input, Notice, Select, cn } from '@/components/ui/primitives';
import { CopyButton } from '@/components/admin/copy-button';

type Role = { id: number; key: string; name_ar: string };
type Permission = { id: number; key: string; group_key: string; description_ar: string };

export function AddAdminDialog({ roles, canCreateLogins }: { roles: Role[]; canCreateLogins: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const email = String(fd.get('email') ?? '');
    setPending(true);
    setError(null);
    const res = await addAdmin({ email, full_name: String(fd.get('full_name') ?? ''), role_id: Number(fd.get('role_id')) });
    setPending(false);
    if (!res.ok) return setError(res.error);
    setCreated({ email: email.trim().toLowerCase(), password: res.data!.password });
    router.refresh();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => { setOpen(v); if (!v) { setCreated(null); setError(null); } }}
      title="إضافة مدير"
      trigger={<Button variant="primary"><UserPlus /> إضافة مدير</Button>}
    >
      {!canCreateLogins ? (
        <Notice tone="warn">
          لإنشاء حسابات الدخول من هنا أضف <Code>SUPABASE_SECRET_KEY</Code> في متغيرات Vercel. يمكنك مؤقتاً إنشاء المستخدم من لوحة Supabase.
        </Notice>
      ) : created ? (
        <div className="flex flex-col gap-4">
          <Notice tone="ok">أُنشئ الحساب. أرسل هذه البيانات للمدير بطريقة آمنة. كلمة المرور المؤقتة لا تظهر مرة أخرى.</Notice>
          <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-3 text-sm">
            <dt className="text-mute">البريد</dt>
            <dd dir="ltr" className="text-end">{created.email}</dd>
            <dt className="text-mute">كلمة المرور المؤقتة</dt>
            <dd className="flex items-center justify-end gap-2"><Code>{created.password}</Code><CopyButton text={created.password} /></dd>
          </dl>
          <p className="text-sm text-mute">يغيّرها المدير بعد أول دخول من قائمة حسابه ← «تغيير كلمة المرور».</p>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="الاسم الكامل"><Input name="full_name" required minLength={2} /></Field>
          <Field label="البريد الإلكتروني"><Input name="email" type="email" dir="ltr" required /></Field>
          <Field label="الدور">
            <Select name="role_id" defaultValue={roles.find((r) => r.key === 'admin')?.id ?? roles[0]?.id}>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name_ar}</option>)}
            </Select>
          </Field>
          {error ? <Notice tone="error">{error}</Notice> : null}
          <div className="flex justify-end"><Button type="submit" variant="primary" disabled={pending}>{pending ? 'جارٍ الإنشاء…' : 'إضافة مدير'}</Button></div>
        </form>
      )}
    </Dialog>
  );
}

export function AdminRowControls({ id, roleId, isActive, roles, isSelf }: { id: string; roleId: number; isActive: boolean; roles: Role[]; isSelf: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function run(patch: { role_id?: number; is_active?: boolean }) {
    setBusy(true);
    const res = await updateAdmin({ id, ...patch });
    setBusy(false);
    if (!res.ok) toast.error(res.error);
    else toast.success(res.message ?? 'حُفظ');
    router.refresh();
  }

  if (isSelf) return <span className="text-xs text-faint">حسابك</span>;
  return (
    <div className="flex items-center justify-end gap-2">
      <Select
        aria-label="الدور"
        className="h-8 w-40 text-xs"
        defaultValue={roleId}
        disabled={busy}
        onChange={(e) => run({ role_id: Number(e.currentTarget.value) })}
      >
        {roles.map((r) => <option key={r.id} value={r.id}>{r.name_ar}</option>)}
      </Select>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => run({ is_active: !isActive })}>
        {isActive ? 'تعطيل' : 'تفعيل'}
      </Button>
    </div>
  );
}

const GROUP_LABEL: Record<string, string> = {
  dashboard: 'لوحة المعلومات', subscribers: 'المشتركون', codes: 'الأكواد', subscriptions: 'الاشتراكات', plans: 'الخطط',
  devices: 'الأجهزة', payments: 'المدفوعات', reports: 'التقارير', content: 'المحتوى', notifications: 'الإشعارات',
  api: 'خدمات API', settings: 'الإعدادات', roles: 'الأدوار', audit: 'سجل النشاط',
};

export function RoleMatrix({
  roles,
  permissions,
  grants,
  editable,
}: {
  roles: Role[];
  permissions: Permission[];
  grants: Record<number, number[]>;
  editable: boolean;
}) {
  const router = useRouter();
  const editableRoles = roles.filter((r) => r.key !== 'super_admin');
  const [state, setState] = useState(() => Object.fromEntries(editableRoles.map((r) => [r.id, new Set(grants[r.id] ?? [])])) as Record<number, Set<number>>);
  const [saving, setSaving] = useState(false);
  const dirty = useMemo(
    () => editableRoles.filter((r) => {
      const a = state[r.id]!;
      const b = new Set(grants[r.id] ?? []);
      return a.size !== b.size || [...a].some((x) => !b.has(x));
    }),
    [state, grants, editableRoles],
  );

  const groups = useMemo(() => {
    const m = new Map<string, Permission[]>();
    for (const p of permissions) m.set(p.group_key, [...(m.get(p.group_key) ?? []), p]);
    return [...m.entries()];
  }, [permissions]);

  function toggle(roleId: number, permId: number) {
    setState((s) => {
      const next = new Set(s[roleId]);
      if (next.has(permId)) next.delete(permId);
      else next.add(permId);
      return { ...s, [roleId]: next };
    });
  }

  async function save() {
    setSaving(true);
    for (const r of dirty) {
      const res = await setRolePermissions(r.id, [...state[r.id]!]);
      if (!res.ok) {
        toast.error(`${r.name_ar}: ${res.error}`);
        setSaving(false);
        return;
      }
    }
    setSaving(false);
    toast.success('حُفظت الصلاحيات');
    router.refresh();
  }

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-line">
              <th className="sticky start-0 bg-panel px-3 py-2 text-start font-medium text-mute">الصلاحية</th>
              <th className="px-2 py-2 text-center text-xs font-medium text-mute">مدير عام</th>
              {editableRoles.map((r) => <th key={r.id} className="px-2 py-2 text-center text-xs font-medium text-mute">{r.name_ar}</th>)}
            </tr>
          </thead>
          <tbody>
            {groups.map(([g, perms]) => (
              <GroupRows key={g} label={GROUP_LABEL[g] ?? g} perms={perms} roles={editableRoles} state={state} toggle={toggle} editable={editable} />
            ))}
          </tbody>
        </table>
      </div>
      {editable ? (
        <div className="sticky bottom-0 mt-4 flex items-center justify-end gap-3 border-t border-line bg-panel py-3">
          {dirty.length ? <span className="text-sm text-mute">تغييرات غير محفوظة في {dirty.map((r) => r.name_ar).join('، ')}</span> : null}
          <Button variant="primary" disabled={!dirty.length || saving} onClick={save}>{saving ? 'جارٍ الحفظ…' : 'حفظ الصلاحيات'}</Button>
        </div>
      ) : null}
    </div>
  );
}

function GroupRows({
  label, perms, roles, state, toggle, editable,
}: {
  label: string; perms: Permission[]; roles: Role[]; state: Record<number, Set<number>>; toggle: (r: number, p: number) => void; editable: boolean;
}) {
  return (
    <>
      <tr><td colSpan={roles.length + 2} className="bg-panel-2/60 px-3 py-1.5 text-xs font-medium text-mute">{label}</td></tr>
      {perms.map((p) => (
        <tr key={p.id} className="border-b border-line/60 hover:bg-panel-2/40">
          <td className="sticky start-0 bg-panel px-3 py-2">
            {p.description_ar}
            <span className="block text-right font-mono text-[11px] text-faint" dir="ltr">{p.key}</span>
          </td>
          <td className="px-2 py-2 text-center text-lamp-active" title="المدير العام يملك كل الصلاحيات">●</td>
          {roles.map((r) => {
            const on = state[r.id]!.has(p.id);
            return (
              <td key={r.id} className="px-2 py-2 text-center">
                <input
                  type="checkbox"
                  aria-label={`${r.name_ar}: ${p.description_ar}`}
                  checked={on}
                  disabled={!editable}
                  onChange={() => toggle(r.id, p.id)}
                  className={cn('size-4 accent-blue', !editable && 'opacity-60')}
                />
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}
