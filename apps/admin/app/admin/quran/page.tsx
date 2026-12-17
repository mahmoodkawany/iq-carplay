import type { Metadata } from 'next';
import { ResourceScreen } from '@/components/admin/resource-screen';

export const metadata: Metadata = { title: 'القرآن الكريم' };

export default function Page() {
  return <ResourceScreen resourceKey="quran" />;
}
