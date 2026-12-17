import type { Metadata } from 'next';
import { guard, Forbidden } from '@/lib/page-guard';
import { ResourceScreen } from '@/components/admin/resource-screen';
import { QuranResources } from '@/components/admin/quran-resources';

export const metadata: Metadata = { title: 'القرآن الكريم' };

export default async function Page() {
  const admin = await guard('content.read');
  if (!admin) return <Forbidden />;
  return (
    <>
      <ResourceScreen resourceKey="quran" />
      <div className="mt-6">
        <QuranResources admin={admin} />
      </div>
    </>
  );
}
