import type { Metadata } from 'next';
import { guard, Forbidden } from '@/lib/page-guard';
import { PageHeader } from '@/components/ui/primitives';
import { QuranStatus } from '@/components/admin/quran-status';

export const metadata: Metadata = { title: 'إدارة API' };

export default async function Page() {
  const admin = await guard('api.read');
  if (!admin) return <Forbidden />;
  return (
    <>
      <PageHeader
        title="Quran Foundation API"
        description="الخدمة الخارجية الوحيدة: نص القرآن الكريم والتلاوات والترجمة والتفسير. المفاتيح تُحفظ على الخادم مشفّرة، والتطبيق لا يرى إلا ما يمرره الخادم."
      />
      <QuranStatus admin={admin} />
    </>
  );
}
