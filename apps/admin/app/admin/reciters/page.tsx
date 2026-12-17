import type { Metadata } from 'next';
import { ResourceScreen } from '@/components/admin/resource-screen';

export const metadata: Metadata = { title: 'القراء والتلاوات' };

export default function Page() {
  return <ResourceScreen resourceKey="reciters" />;
}
