import type { Metadata } from 'next';
import { ResourceScreen } from '@/components/admin/resource-screen';
import { Notice } from '@/components/ui/primitives';

export const metadata: Metadata = { title: 'إدارة API' };

export default function Page() {
  return (
    <>
      <ResourceScreen resourceKey="api" />
      <div className="mt-4">
        <Notice tone="info">
          حفظ بيانات الاعتماد (API Key و Client Secret) مشفّرة، واختبار الاتصال، وسجل الأخطاء، وتدوير المفاتيح تُضاف في
          المرحلة الرابعة. جميع الطلبات للخدمات الخارجية ستمر عبر الخادم مع حماية من الوصول للشبكات الداخلية (SSRF).
        </Notice>
      </div>
    </>
  );
}
