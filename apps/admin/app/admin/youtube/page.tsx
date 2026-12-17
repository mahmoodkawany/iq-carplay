import type { Metadata } from 'next';
import { ResourceScreen } from '@/components/admin/resource-screen';

export const metadata: Metadata = { title: 'YouTube' };

export default function Page() {
  return <ResourceScreen resourceKey="youtube" />;
}
