import type { Metadata } from 'next';
import { guard, Forbidden } from '@/lib/page-guard';
import { createSupabaseServer } from '@/lib/supabase/server';
import { fmtDateTime } from '@/lib/format';
import { Lamp, Notice, PageHeader, Panel, TD, TH, TR, Table, Tag } from '@/components/ui/primitives';
import { AddAdminDialog, AdminRowControls, RoleMatrix } from './tools';
import { hasSupabaseSecretKeySource } from '@iq-carplay/api/server';

export const metadata: Metadata = { title: 'المدراء والصلاحيات' };

export default async function RolesPage() {
  const admin = await guard('roles.manage');
  if (!admin) return <Forbidden />;
  const supabase = await createSupabaseServer();

  const [admins, roles, permissions, grants] = await Promise.all([
    supabase.from('admins').select('id, email, full_name, role_id, is_active, last_login_at, created_at').order('created_at'),
    supabase.from('roles').select('id, key, name_ar, description').order('id'),
    supabase.from('permissions').select('id, key, group_key, description_ar').order('id'),
    supabase.from('role_permissions').select('role_id, permission_id'),
  ]);
  const error = admins.error ?? roles.error ?? permissions.error ?? grants.error;

  const roleList = (roles.data ?? []) as { id: number; key: string; name_ar: string; description: string | null }[];
  const roleName = new Map(roleList.map((r) => [r.id, r.name_ar]));
  const grantMap: Record<number, number[]> = {};
  for (const g of grants.data ?? []) (grantMap[g.role_id as number] ??= []).push(g.permission_id as number);
  const canCreateLogins = hasSupabaseSecretKeySource();

  return (
    <>
      <PageHeader
        title="المدراء والصلاحيات"
        description="كل مدير له دور واحد، والدور يحدد ما يراه وما يغيّره. كل تغيير هنا يُسجّل في سجل النشاط."
        actions={<AddAdminDialog roles={roleList} canCreateLogins={canCreateLogins} />}
      />
      {error ? <Notice tone="error">{error.message}</Notice> : null}

      <Panel title="المدراء" className="mb-6">
        <Table>
          <thead><tr><TH>المدير</TH><TH>الدور</TH><TH>الحالة</TH><TH>آخر دخول</TH><TH /></tr></thead>
          <tbody>
            {(admins.data ?? []).map((a) => (
              <TR key={a.id}>
                <TD>
                  <span className="font-medium">{a.full_name}</span>
                  <span className="block text-right text-xs text-mute" dir="ltr">{a.email}</span>
                </TD>
                <TD>{roleName.get(a.role_id) ?? '—'}{a.id === admin.userId ? <Tag className="ms-2">أنت</Tag> : null}</TD>
                <TD>{a.is_active ? <Lamp color="text-lamp-active" label="فعّال" /> : <Lamp color="text-lamp-pending" label="معطّل" />}</TD>
                <TD className="text-mute">{fmtDateTime(a.last_login_at)}</TD>
                <TD><AdminRowControls id={a.id} roleId={a.role_id} isActive={a.is_active} roles={roleList} isSelf={a.id === admin.userId} /></TD>
              </TR>
            ))}
          </tbody>
        </Table>
      </Panel>

      <Panel title="صلاحيات الأدوار" description="المدير العام يملك كل الصلاحيات دائماً. امنح «إدارة المدراء والأدوار» للمدير العام فقط.">
        <RoleMatrix
          roles={roleList}
          permissions={(permissions.data ?? []) as { id: number; key: string; group_key: string; description_ar: string }[]}
          grants={grantMap}
          editable
        />
      </Panel>
    </>
  );
}
