import type { Metadata } from 'next';
import { ResourceScreen } from '@/components/admin/resource-screen';

export const metadata: Metadata = { title: 'أرقام الخدمات' };

export default function Page() {
  return <ResourceScreen resourceKey="service_contacts" />;
}
