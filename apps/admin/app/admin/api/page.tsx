import type { Metadata } from 'next';
import { ResourceScreen } from '@/components/admin/resource-screen';
import { QuranStatus } from '@/components/admin/quran-status';
import { Notice } from '@/components/ui/primitives';

export const metadata: Metadata = { title: 'إدارة API' };

export default function Page() {
  return (
    <>
      <ResourceScreen resourceKey="api" />
      <div className="mt-6 flex flex-col gap-4">
        <QuranStatus />
        <Notice tone="info">
          مفاتيح Quran Foundation تُحفظ في متغيرات Vercel ولا تُعرض هنا أبداً. حفظ مفاتيح الخدمات الأخرى مشفّرة من هذه الصفحة،
          وسجل أخطائها، وتدويرها تُضاف مع خدماتها. كل الطلبات للخدمات الخارجية تمر عبر الخادم بعناوين ثابتة.
        </Notice>
      </div>
    </>
  );
}
