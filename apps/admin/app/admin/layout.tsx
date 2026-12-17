import type { ReactNode } from 'react';
import { requireAdmin, can } from '@/lib/auth';
import { NAV } from '@/components/shell/nav';
import { Sidebar } from '@/components/shell/sidebar';
import { AccountMenu } from '@/components/shell/account-menu';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const admin = await requireAdmin();
  const groups = NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => i.permission === null || can(admin, i.permission)),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="flex min-h-dvh flex-col lg:flex-row">
      <Sidebar groups={groups} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-end border-b border-line px-6 py-3">
          <AccountMenu name={admin.fullName} role={admin.roleName} email={admin.email} />
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
