import { quranSetup } from '@/lib/quran';
import { Code, Lamp, Notice, Panel } from '@/components/ui/primitives';
import { QuranTestButton } from './quran-test-button';

/** Quran Foundation connection status (configuration only — never the secret). */
export function QuranStatus() {
  const s = quranSetup();
  return (
    <Panel
      title="Quran Foundation"
      description="مصدر النص القرآني والتلاوات. المفاتيح محفوظة في Vercel فقط، والتطبيق لا يرى إلا ما يمرره الخادم."
      actions={s.state === 'ready' ? <QuranTestButton /> : null}
    >
      {s.state === 'off' ? (
        <Notice tone="warn">
          غير مضبوط. أضف في Vercel ← Settings ← Environment Variables:
          <ul className="mt-2 flex flex-col items-end gap-1" dir="ltr">
            <li><Code>QURAN_FOUNDATION_CLIENT_ID</Code></li>
            <li><Code>QURAN_FOUNDATION_CLIENT_SECRET</Code></li>
            <li><Code>QURAN_FOUNDATION_ENV=prelive</Code></li>
          </ul>
          <span className="mt-2 block">ثم أعد النشر (Redeploy).</span>
        </Notice>
      ) : s.state === 'invalid' ? (
        <Notice tone="error">
          إعداد غير صالح: <span dir="ltr">{s.message}</span>
        </Notice>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
          <dt className="text-mute">الحالة</dt>
          <dd><Lamp color="text-lamp-active" label="مضبوط" /></dd>
          <dt className="text-mute">البيئة</dt>
          <dd>
            <Code>{s.env}</Code>
            {s.env === 'prelive' ? <span className="ms-2 text-xs text-lamp-expired">بيئة تجريبية — استبدلها بمفاتيح production قبل الإطلاق</span> : null}
          </dd>
          <dt className="text-mute">الصلاحيات</dt>
          <dd><Code>{s.scopes.join(' ')}</Code></dd>
          <dt className="text-mute">Client ID</dt>
          <dd><Code>{s.clientIdHint}</Code></dd>
        </dl>
      )}
    </Panel>
  );
}
