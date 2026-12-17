import type { Metadata } from 'next';
import { ResourceScreen } from '@/components/admin/resource-screen';

export const metadata: Metadata = { title: 'المواقع الإلكترونية' };

export default function Page() {
  return <ResourceScreen resourceKey="websites" />;
}
