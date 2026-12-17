import { ShieldOff } from 'lucide-react';
import { requireAdmin, can, type AdminContext } from './auth';

/** For pages: returns the admin when allowed, or null (render <Forbidden/>). */
export async function guard(permission: string | null): Promise<AdminContext | null> {
  const admin = await requireAdmin();
  if (permission && !can(admin, permission)) return null;
  return admin;
}

export function Forbidden() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <ShieldOff className="size-8 text-faint" />
      <p className="font-medium">لا تملك صلاحية عرض هذه الصفحة</p>
      <p className="text-sm text-mute">اطلب من المدير العام إضافة الصلاحية إلى دورك.</p>
    </div>
  );
}
