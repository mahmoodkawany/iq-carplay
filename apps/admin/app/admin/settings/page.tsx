import type { Metadata } from 'next';
import { getServerApi, hasSupabaseSecretKeySource } from '@iq-carplay/api/server';
import { can } from '@/lib/auth';
import { guard, Forbidden } from '@/lib/page-guard';
import { ResourceScreen } from '@/components/admin/resource-screen';
import { ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import { buttonClass, Code, Lamp, Notice, PageHeader, Panel } from '@/components/ui/primitives';
import { KeyGenerator } from './key-generator';

export const metadata: Metadata = { title: 'إعدادات النظام' };

/** Only the NAMES of variables and whether they are set are shown — never the values. */
function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="grid size-7 shrink-0 place-items-center rounded-full border border-line-strong text-sm font-semibold tabular-nums">{n}</span>
      <div className="flex min-w-0 flex-col text-sm leading-relaxed">
        <p className="mb-0.5 font-semibold">{title}</p>
        <div className="text-mute">{children}</div>
      </div>
    </div>
  );
}

const ENV_GROUPS: { title: string; vars: { name: string; optional?: boolean; note?: ReactNode }[] }[] = [
  {
    title: 'Supabase',
    vars: [
      { name: 'NEXT_PUBLIC_SUPABASE_URL' },
      { name: 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY' },
      { name: 'SUPABASE_SECRET_KEY', note: <>يُجلب تلقائياً عبر <bdi dir="ltr">IQC_KEY_BOOTSTRAP_TOKEN</bdi>، أو من <bdi dir="ltr">Supabase › Project Settings › API Keys</bdi></> },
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
    title: 'Quran Foundation (اختياري — الأسهل من صفحة «إدارة API»)',
    vars: [
      { name: 'QURAN_FOUNDATION_CLIENT_ID', optional: true },
      { name: 'QURAN_FOUNDATION_CLIENT_SECRET', optional: true },
      { name: 'QURAN_FOUNDATION_ENV', optional: true },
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

  const supabaseRef = /^https:\/\/([a-z0-9]+)\.supabase\.co/.exec(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '')?.[1];
  const supabaseKeysUrl = supabaseRef ? `https://supabase.com/dashboard/project/${supabaseRef}/settings/api-keys` : 'https://supabase.com/dashboard';
  const vercelProject = process.env.IQC_VERCEL_PROJECT_URL?.replace(/\/$/, '') ?? null;
  const vercelEnvUrl = vercelProject ? `${vercelProject}/settings/environment-variables` : 'https://vercel.com/dashboard';
  const vercelDeploysUrl = vercelProject ? `${vercelProject}/deployments` : 'https://vercel.com/dashboard';
  const canWrite = can(admin, 'settings.write');

  const statusPanel = (
    <Panel
      title="حالة خادم الترخيص"
      description="تظهر هنا أسماء المتغيرات في Vercel وحالتها فقط، لا قيمها."
    >
      <div className="mb-4">
        {serverReady ? (
          <Lamp color="text-lamp-active" label="جاهز: توليد الأكواد والتفعيل يعملان" />
        ) : (
          <>
            <Lamp color="text-lamp-expired" label="غير مكتمل: لا يمكن توليد الأكواد ولا التفعيل بعد" />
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
                const set = v.name === 'SUPABASE_SECRET_KEY' ? hasSupabaseSecretKeySource() : Boolean(process.env[v.name]);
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
  );

  return (
    <>
      <PageHeader title="إعدادات النظام" description="حدود التفعيل والفترة المجانية والسماح بعد الانتهاء وغيرها. التغييرات تسري فوراً." />

      {!serverReady && canWrite ? (
        <Panel
          className="mb-6"
          title="إعداد الخادم — مرة واحدة فقط"
          description="بدون هذه الخطوة لا يعمل توليد الأكواد ولا التفعيل ولا حفظ مفاتيح Quran Foundation. تستغرق دقيقتين."
        >
          <ol className="grid gap-6 lg:grid-cols-2">
            <li className="flex flex-col gap-4">
              <Step n={1} title="انسخ المفتاح السري من Supabase">
                افتح صفحة المفاتيح، وفي قسم <bdi dir="ltr">Secret keys</bdi> انسخ المفتاح الذي يبدأ بـ <Code>sb_secret_</Code> (أنشئ واحداً إن لم يوجد).
                <a href={supabaseKeysUrl} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'sm', 'mt-2 flex w-fit')}>
                  <ExternalLink /> افتح مفاتيح Supabase
                </a>
              </Step>
              <Step n={2} title="ولّد الكتلة وانسخها">
                الصق المفتاح في الحقل المقابل، اضغط «توليد الكتلة» ثم «نسخ الكل». تُولَّد المفاتيح الأخرى داخل متصفحك.
              </Step>
              <Step n={3} title="الصقها في Vercel">
                في صفحة المتغيرات اضغط <bdi dir="ltr">Add Environment Variable</bdi> والصق الكتلة كاملة في أول خانة <bdi dir="ltr">Key</bdi>، فيوزّعها Vercel على
                متغيرات منفصلة. اختر <bdi dir="ltr">All Environments</bdi> ثم <bdi dir="ltr">Save</bdi>.
                <a href={vercelEnvUrl} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'sm', 'mt-2 flex w-fit')}>
                  <ExternalLink /> افتح متغيرات Vercel
                </a>
              </Step>
              <Step n={4} title="أعد النشر">
                في <bdi dir="ltr">Deployments</bdi> افتح قائمة ⋯ لآخر نشر واختر <bdi dir="ltr">Redeploy</bdi>. بعد دقيقة حدّث هذه الصفحة: تصبح الحالة خضراء.
                <a href={vercelDeploysUrl} target="_blank" rel="noreferrer" className={buttonClass('secondary', 'sm', 'mt-2 flex w-fit')}>
                  <ExternalLink /> افتح Deployments
                </a>
              </Step>
            </li>
            <li className="rounded-[var(--radius-panel)] border border-line bg-panel-2/40 p-4">
              <KeyGenerator alreadyConfigured={iqcConfigured} />
            </li>
          </ol>
        </Panel>
      ) : null}

      <div className={serverReady || !canWrite ? 'mb-6 grid gap-6 lg:grid-cols-2' : 'mb-6'}>
        {statusPanel}
        {serverReady && canWrite ? (
          <Panel title="تدوير مفاتيح الخادم" description="للطوارئ فقط، مثل تسرّب المفاتيح.">
            <details>
              <summary className="cursor-pointer text-sm text-mute">إظهار مولّد المفاتيح</summary>
              <div className="mt-4">
                <KeyGenerator alreadyConfigured={iqcConfigured} />
              </div>
            </details>
          </Panel>
        ) : !canWrite ? (
          <Notice>إعداد الخادم متاح لمن يملك صلاحية تعديل الإعدادات.</Notice>
        ) : null}
      </div>

      <ResourceScreen resourceKey="settings" embedded />
    </>
  );
}
