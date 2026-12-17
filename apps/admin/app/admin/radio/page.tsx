import type { Metadata } from 'next';
import { ResourceScreen } from '@/components/admin/resource-screen';

export const metadata: Metadata = { title: 'الراديو' };

export default function Page() {
  return <ResourceScreen resourceKey="radio" />;
}
