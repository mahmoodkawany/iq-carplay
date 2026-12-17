'use client';

import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Button, Notice } from '@/components/ui/primitives';
import { CopyButton } from '@/components/admin/copy-button';
import { envBlock, generateServerKeys as generate, type GeneratedKeys as Generated } from '@/lib/keygen';

/**
 * Generates the IQC_* server secrets entirely in this browser with WebCrypto.
 * Nothing is sent to the server: the admin copies the values into Vercel.
 * Output format matches scripts/generate-secrets.mjs.
 */
export function KeyGenerator({ alreadyConfigured }: { alreadyConfigured: boolean }) {
  const [out, setOut] = useState<Generated | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setError(null);
    try {
      setOut(await generate());
    } catch {
      setError('هذا المتصفح لا يدعم توليد مفاتيح Ed25519. استخدم Chrome أو Edge أو Firefox أو Safari بإصدار حديث، أو شغّل pnpm keys:generate.');
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {alreadyConfigured ? (
        <Notice tone="warn">
          المفاتيح مضبوطة مسبقاً. استبدال <span dir="ltr">IQC_CODE_PEPPERS</span> أو <span dir="ltr">IQC_TOKEN_PEPPER</span> أو <span dir="ltr">IQC_DEVICE_PEPPER</span> يُبطل كل الأكواد غير المستخدمة وجلسات الأجهزة الحالية،
          واستبدال <span dir="ltr">IQC_MASTER_KEYS</span> يمنع فك بيانات API المحفوظة. للتدوير أضف إصداراً جديداً بجانب القديم بدل الاستبدال.
        </Notice>
      ) : null}
      <p className="text-sm text-mute">
        تُولَّد المفاتيح داخل متصفحك فقط ولا تُرسل إلى أي خادم. انسخ القسم الأول إلى Vercel ← Settings ← Environment Variables (يمكن لصقه كاملاً في خانة الاسم ليُقسَّم تلقائياً)،
        ثم أعد النشر. احفظ نسخة في مكان آمن: فقدان المفتاح الخاص يعني إعادة تفعيل كل الأجهزة.
      </p>
      <div>
        <Button onClick={run}><KeyRound /> {out ? 'توليد مجموعة جديدة' : 'توليد المفاتيح'}</Button>
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {out ? (
        <div className="flex flex-col gap-4">
          <EnvBox title="خادم الترخيص (Vercel) — سري" text={envBlock(out.server)} />
          <EnvBox title="تطبيق الجوال (apps/mobile/.env) — عام" text={envBlock(out.mobile)} />
        </div>
      ) : null}
    </div>
  );
}

function EnvBox({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-[var(--radius-control)] border border-line bg-asphalt p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{title}</p>
        <CopyButton text={text} />
      </div>
      <pre dir="ltr" className="max-h-72 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-mute">{text}</pre>
    </div>
  );
}
