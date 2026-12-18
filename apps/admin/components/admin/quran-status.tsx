import Link from 'next/link';
import { can, type AdminContext } from '@/lib/auth';
import { fmtDateTime } from '@/lib/format';
import { loadStoredQuran, masterKeysState, quranSetup } from '@/lib/quran';
import { createSupabaseServer } from '@/lib/supabase/server';
import { Code, Lamp, Notice, Panel } from '@/components/ui/primitives';
import { QuranTestButton } from './quran-test-button';
import { QuranCredentialsForm } from './quran-credentials-form';

/** Quran Foundation: status, connection test and the key form. Never shows the secret. */
export async function QuranStatus({ admin }: { admin: AdminContext }) {
  const supabase = await createSupabaseServer();
  const [setup, stored, integration] = await Promise.all([
    quranSetup(),
    loadStoredQuran(),
    supabase.from('api_integrations').select('last_status, last_checked_at, last_error').eq('key', 'quran_foundation').maybeSingle(),
  ]);
  const master = masterKeysState();
  const check = integration.data;
  const fromEnv = setup.state === 'ready' && setup.source === 'env';
  const canEdit = can(admin, 'api.secrets');

  return (
    <div className="grid gap-6 xl:grid-cols-5">
      <Panel className="xl:col-span-2" title="الحالة" actions={setup.state === 'ready' ? <QuranTestButton /> : null}>
        {setup.state === 'ready' ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
            <dt className="text-mute">الحالة</dt>
            <dd><Lamp color="text-lamp-active" label="مضبوط" /></dd>
            <dt className="text-mute">المصدر</dt>
            <dd>{fromEnv ? 'متغيرات Vercel' : 'لوحة التحكم (مشفّرة)'}</dd>
            <dt className="text-mute">البيئة</dt>
            <dd>
              {setup.config.env === 'prelive' ? 'تجريبية (prelive)' : 'إنتاج (production)'}
              {setup.config.env === 'prelive' ? <span className="block text-xs text-lamp-expired">استبدلها بمفاتيح الإنتاج قبل الإطلاق</span> : null}
            </dd>
            <dt className="text-mute">Client ID</dt>
            <dd><Code>{setup.clientIdHint}</Code></dd>
            {setup.secretHint ? (
              <>
                <dt className="text-mute">Client Secret</dt>
                <dd><Code>{`••••${setup.secretHint.replace('…', '')}`}</Code></dd>
              </>
            ) : null}
            {setup.savedAt ? (
              <>
                <dt className="text-mute">حُفظت</dt>
                <dd className="text-mute">{fmtDateTime(setup.savedAt)}</dd>
              </>
            ) : null}
            <dt className="text-mute">آخر اختبار</dt>
            <dd>
              {check?.last_checked_at ? (
                check.last_status === 'ok' ? (
                  <Lamp color="text-lamp-active" label={`ناجح — ${fmtDateTime(check.last_checked_at)}`} />
                ) : (
                  <>
                    <Lamp color="text-lamp-revoked" label={`فشل — ${fmtDateTime(check.last_checked_at)}`} />
                    {check.last_error ? <span className="mt-1 block text-xs text-mute">{check.last_error}</span> : null}
                  </>
                )
              ) : (
                <span className="text-mute">لم يُختبر بعد</span>
              )}
            </dd>
          </dl>
        ) : setup.state === 'invalid' ? (
          <Notice tone="error">لا يمكن استخدام المفاتيح المحفوظة: {setup.message}. أعد إدخالها.</Notice>
        ) : setup.state === 'needs_master_key' ? (
          <Notice tone="warn">المفاتيح محفوظة لكن الخادم لا يملك IQC_MASTER_KEYS لفكّ تشفيرها.</Notice>
        ) : (
          <p className="text-sm text-mute">لم تُضف المفاتيح بعد. أدخلها في النموذج ثم اضغط «اختبار الاتصال».</p>
        )}
      </Panel>

      <Panel className="xl:col-span-3" title="المفاتيح" description="من Quran Foundation Developer Console ← Credentials.">
        {!master.ok ? (
          <Notice tone="warn">
            يحفظ الخادم المفاتيح مشفّرة بمفتاح IQC_MASTER_KEYS، وهو غير مضبوط بعد في Vercel. أكمل إعداد الخادم مرة واحدة من{' '}
            <Link href="/admin/settings" className="text-cyan underline">إعدادات النظام</Link>، ثم ارجع إلى هنا.
          </Notice>
        ) : !canEdit ? (
          <Notice>تعديل المفاتيح يتطلب صلاحية «حفظ وتدوير بيانات الاعتماد السرية».</Notice>
        ) : (
          <>
            {fromEnv ? (
              <Notice className="mb-4">
                المفاتيح الحالية من متغيرات Vercel (QURAN_FOUNDATION_*). المفاتيح التي تحفظها هنا تُستخدم بدلاً منها خلال دقيقة، فلا حاجة لتعديل Vercel.
              </Notice>
            ) : null}
            <QuranCredentialsForm
              hasSaved={Boolean(stored?.credentials.client_secret)}
              environment={stored?.environment === 'production' ? 'production' : 'prelive'}
              scopes={stored?.scopes ?? ''}
            />
          </>
        )}
      </Panel>
    </div>
  );
}
