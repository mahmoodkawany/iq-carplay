import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createSupabaseServer } from './supabase/server';

export interface AdminContext {
  userId: string;
  email: string;
  fullName: string;
  roleKey: string;
  roleName: string;
  permissions: Set<string>;
  isSuper: boolean;
}

export type AdminLookup =
  | { state: 'ok'; ctx: AdminContext }
  | { state: 'signed_out' }
  | { state: 'not_admin'; email: string | null };

/** Current admin (cached per request). RLS lets an admin read their own row. */
export const getAdmin = cache(async (): Promise<AdminLookup> => {
  const supabase = await createSupabaseServer();
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return { state: 'signed_out' };

  const [{ data: admin }, { data: perms }] = await Promise.all([
    supabase
      .from('admins')
      .select('id, email, full_name, is_active, roles(key, name_ar)')
      .eq('id', user.id)
      .maybeSingle(),
    supabase.rpc('my_permissions'),
  ]);

  if (!admin || !admin.is_active) return { state: 'not_admin', email: user.email ?? null };
  const role = (Array.isArray(admin.roles) ? admin.roles[0] : admin.roles) as { key: string; name_ar: string } | null;
  return {
    state: 'ok',
    ctx: {
      userId: admin.id,
      email: admin.email,
      fullName: admin.full_name,
      roleKey: role?.key ?? '',
      roleName: role?.name_ar ?? '',
      permissions: new Set((perms as string[] | null) ?? []),
      isSuper: role?.key === 'super_admin',
    },
  };
});

export async function requireAdmin(): Promise<AdminContext> {
  const r = await getAdmin();
  if (r.state === 'signed_out') redirect('/login');
  if (r.state === 'not_admin') redirect('/login?e=not_admin');
  return r.ctx;
}

export function can(ctx: AdminContext, permission: string): boolean {
  return ctx.isSuper || ctx.permissions.has(permission);
}
