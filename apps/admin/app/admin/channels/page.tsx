import type { Metadata } from 'next';
import { ResourceScreen } from '@/components/admin/resource-screen';

export const metadata: Metadata = { title: 'القنوات التلفزيونية' };

export default function Page() {
  return (
    <>
      <ResourceScreen resourceKey="channels" />
      <ResourceScreen resourceKey="channel_categories" embedded />
    </>
  );
}
