import type { Metadata } from 'next';
import { getServerApi } from '@iq-carplay/api/server';
import { can } from '@/lib/auth';
import { guard, Forbidden } from '@/lib/page-guard';
import { ResourceScreen } from '@/components/admin/resource-screen';
import { Lamp, Notice, PageHeader, Panel } from '@/components/ui/primitives';
import { KeyGenerator } from './key-generator';

export const metadata: Metadata = { title: 'إعدادات النظام' };

/** Only the NAMES of variables and whether they are set are shown — never the values. */
const ENV_GROUPS: { title: string; vars: { name: string; optional?: boolean; note?: React.ReactNode }[] }[] = [
  {
    title: 'Supabase',
    vars: [
      { name: 'NEXT_PUBLIC_SUPABASE_URL' },
      { name: 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY' },
      { name: 'SUPABASE_SECRET_KEY', note: <>من <bdi dir="ltr">Supabase › Project Settings › API Keys</bdi></> },
    ],
  },
  {
    title: 'خادم الترخيص',
    vars: [
      { name: 'IQC_CODE_PEPPERS' },
      { name: 'IQC_DEVICE_PEPPER' },
      { name: 'IQC_IP_PEPPER' },
      { name: 'IQC_TOKEN_PEPPER' },
      { name: 'IQC_MASTER_KEYS' },
      { name: 'IQC_LICENSE_KEY_ID' },
      { name: 'IQC_LICENSE_PRIVATE_KEY' },
      { name: 'IQC_LICENSE_PUBLIC_KEY' },
      { name: 'IQC_TRUSTED_IP_HEADER', optional: true },
    ],
  },
  {
    title: 'Quran Foundation',
    vars: [
      { name: 'QURAN_FOUNDATION_CLIENT_ID' },
      { name: 'QURAN_FOUNDATION_CLIENT_SECRET' },
      { name: 'QURAN_FOUNDATION_ENV', optional: true, note: 'prelive (افتراضي) أو production' },
      { name: 'QURAN_FOUNDATION_SCOPES', optional: true },
    ],
  },
  {
    title: 'Play Integrity (اختياري)',
    vars: [
      { name: 'PLAY_INTEGRITY_PACKAGE_NAME', optional: true },
      { name: 'PLAY_INTEGRITY_SERVICE_ACCOUNT_B64', optional: true },
    ],
  },
];

export default async function SettingsPage() {
  const admin = await guard('settings.read');
  if (!admin) return <Forbidden />;

  let serverReady = true;
  let serverError = '';
  try {
    await getServerApi();
  } catch (e) {
    serverReady = false;
    // loadConfig errors only name variables ("Missing environment variable X"), never values
    serverError = e instanceof Error ? e.message : 'unknown';
  }
  const iqcConfigured = ['IQC_CODE_PEPPERS', 'IQC_TOKEN_PEPPER', 'IQC_LICENSE_PRIVATE_KEY'].some((n) => Boolean(process.env[n]));

  return (
    <>
      <PageHeader title="إعدادات النظام" description="حدود التفعيل والفترة المجانية والسماح بعد الانتهاء وغيرها. التغييرات تسري فوراً." />

      <div className="mb-6 grid gap-6 lg:grid-cols-2">
        <Panel
          title="حالة خادم الترخيص"
          description="التطبيق يحتاج هذه المتغيرات في Vercel للتفعيل والتجديد. تظهر هنا الأسماء فقط، لا القيم."
        >
          <div className="mb-4">
            {serverReady ? (
              <Lamp color="text-lamp-active" label="جاهز لاستقبال طلبات التطبيق" />
            ) : (
              <>
                <Lamp color="text-lamp-expired" label="غير مكتمل — التطبيق لا يستطيع التفعيل بعد" />
                <p className="mt-1 text-xs text-mute" dir="ltr">{serverError}</p>
              </>
            )}
          </div>
          <div className="flex flex-col gap-4">
            {ENV_GROUPS.map((g) => (
              <div key={g.title}>
                <p className="mb-1.5 text-xs font-medium text-mute">{g.title}</p>
                <ul className="flex flex-col gap-1.5">
                  {g.vars.map((v) => {
                    const set = Boolean(process.env[v.name]);
                    return (
                      <li key={v.name} className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-mono text-xs" dir="ltr">{v.name}</span>
                        <span className="flex items-center gap-2">
                          {!set && v.note ? <span className="hidden text-xs text-faint xl:inline">{v.note}</span> : null}
                          {set ? (
                            <Lamp color="text-lamp-active" label="مضبوط" />
                          ) : v.optional ? (
                            <Lamp color="text-lamp-pending" label={<span className="text-mute">غير مضبوط</span>} />
                          ) : (
                            <Lamp color="text-lamp-expired" label="مفقود" />
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </Panel>

        {can(admin, 'settings.write') ? (
          <Panel title="توليد مفاتيح الخادم" description="مرة واحدة لكل بيئة. احتفظ بها خارج المحادثات والبريد.">
            <KeyGenerator alreadyConfigured={iqcConfigured} />
          </Panel>
        ) : (
          <Notice>توليد المفاتيح متاح لمن يملك صلاحية تعديل الإعدادات.</Notice>
        )}
      </div>

      <ResourceScreen resourceKey="settings" embedded />
    </>
  );
}
