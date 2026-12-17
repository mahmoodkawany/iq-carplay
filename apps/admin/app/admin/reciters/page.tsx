import type { Metadata } from 'next';
import { guard, Forbidden } from '@/lib/page-guard';
import { ResourceScreen } from '@/components/admin/resource-screen';
import { QuranLinker } from '@/components/admin/quran-linker';

export const metadata: Metadata = { title: 'القراء والتلاوات' };

export default async function Page() {
  const admin = await guard('content.read');
  if (!admin) return <Forbidden />;
  return (
    <>
      <ResourceScreen resourceKey="reciters" />
      <div className="mt-6">
        <QuranLinker admin={admin} />
      </div>
    </>
  );
}
