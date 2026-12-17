import type { Metadata } from 'next';
import { ResourceScreen } from '@/components/admin/resource-screen';

export const metadata: Metadata = { title: 'تحديثات التطبيق' };

export default function Page() {
  return <ResourceScreen resourceKey="app_versions" />;
}
