import type { Metadata } from 'next';
import { ResourceScreen } from '@/components/admin/resource-screen';

export const metadata: Metadata = { title: 'إعدادات الدعم وWhatsApp' };

export default function Page() {
  return <ResourceScreen resourceKey="support" />;
}
