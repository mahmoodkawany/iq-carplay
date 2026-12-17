import type { Metadata } from 'next';
import { ResourceScreen } from '@/components/admin/resource-screen';

export const metadata: Metadata = { title: 'الخطط والأسعار' };

export default function Page() {
  return <ResourceScreen resourceKey="plans" />;
}
