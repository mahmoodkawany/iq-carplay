'use client';

import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Button, Field, Input, Notice } from '@/components/ui/primitives';
import { CopyButton } from '@/components/admin/copy-button';
import { envBlock, generateServerKeys, type GeneratedKeys } from '@/lib/keygen';

/**
 * Builds the one block to paste into Vercel: the Supabase secret key the admin
 * pastes here plus freshly generated IQC_* secrets (WebCrypto, in this browser).
 * Nothing is sent to the server. Format matches scripts/generate-secrets.mjs.
 */
export function KeyGenerator({ alreadyConfigured }: { alreadyConfigured: boolean }) {
  const [supabaseKey, setSupabaseKey] = useState('');
  const [out, setOut] = useState<GeneratedKeys | null>(null);
  const [error, setError] = useState<string | null>(null);

  const trimmed = supabaseKey.trim();
  const keyOk = trimmed === '' || /^sb_secret_[A-Za-z0-9_-]{10,}$/.test(trimmed);

  async function run() {
    setError(null);
    if (!keyOk) return setError('المفتاح السري من Supabase يبدأ بـ sb_secret_ (وليس sb_publishable_).');
    try {
      setOut(await generateServerKeys());
    } catch {
      setError('هذا المتصفح لا يدعم توليد مفاتيح Ed25519. استخدم Chrome أو Edge أو Firefox أو Safari بإصدار حديث، أو شغّل pnpm keys:generate.');
    }
  }

  const server: [string, string][] | null = out
    ? [...(trimmed ? ([['SUPABASE_SECRET_KEY', trimmed]] as [string, string][]) : []), ...out.server]
    : null;

  return (
    <div className="flex flex-col gap-4">
      {alreadyConfigured ? (
        <Notice tone="warn">
          مفاتيح الخادم مضبوطة مسبقاً. استبدالها بمجموعة جديدة يُبطل الأكواد غير المستخدمة وجلسات الأجهزة الحالية، ويمنع فك مفاتيح Quran Foundation
          المحفوظة. لا تستبدلها إلا عند الضرورة.
        </Notice>
      ) : null}
      <Field label="المفتاح السري من Supabase" help="الصقه ليُضاف إلى الكتلة نفسها. يبقى في هذه الصفحة فقط ولا يُرسل ولا يُحفظ.">
        <Input
          value={supabaseKey}
          onChange={(e) => setSupabaseKey(e.currentTarget.value)}
          type="password"
          dir="ltr"
          placeholder="sb_secret_…"
          autoComplete="off"
          spellCheck={false}
        />
      </Field>
      <div>
        <Button onClick={run} variant={out ? 'secondary' : 'primary'}>
          <KeyRound /> {out ? 'توليد مجموعة جديدة' : 'توليد الكتلة'}
        </Button>
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {server && out ? (
        <>
          <EnvBox title="انسخها والصقها كاملة في Vercel — سرية" text={envBlock(server)} />
          {!trimmed ? <Notice tone="warn">الكتلة بلا SUPABASE_SECRET_KEY. أضفه في Vercel بشكل منفصل.</Notice> : null}
          <p className="text-xs text-mute">احفظ نسخة منها في مكان آمن (مدير كلمات مرور). فقدانها يعني إعادة تفعيل كل الأجهزة.</p>
          <details className="text-sm text-mute">
            <summary className="cursor-pointer">للمطوّر: قيم تطبيق Android (عامة)</summary>
            <div className="mt-2">
              <EnvBox title="apps/mobile/.env" text={envBlock(out.mobile)} />
            </div>
          </details>
        </>
      ) : null}
    </div>
  );
}

function EnvBox({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-[var(--radius-control)] border border-line bg-asphalt p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{title}</p>
        <CopyButton text={text} label="نسخ الكل" />
      </div>
      <pre dir="ltr" className="max-h-60 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed text-mute">{text}</pre>
    </div>
  );
}
