'use client';

import { useState } from 'react';
import { PlugZap } from 'lucide-react';
import { testQuranConnection, type QuranTestResult } from '@/lib/actions/quran';
import { Button, Notice } from '@/components/ui/primitives';

export function QuranTestButton() {
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ ok: true; data: QuranTestResult } | { ok: false; error: string } | null>(null);

  async function run() {
    setPending(true);
    const r = await testQuranConnection();
    setPending(false);
    setResult(r.ok ? { ok: true, data: r.data! } : { ok: false, error: r.error });
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <Button size="sm" onClick={run} disabled={pending}>
        <PlugZap /> {pending ? 'جارٍ الاختبار…' : 'اختبار الاتصال'}
      </Button>
      {result ? (
        <div className="max-w-md" aria-live="polite">
          {result.ok ? (
            <Notice tone="ok">
              الاتصال يعمل ({result.data.env}): {result.data.chapters} سورة و{result.data.reciters} قارئاً متاحاً، خلال {result.data.ms} ملّي ثانية.
              {result.data.scopes.length && !result.data.scopes.includes('content.tafsirs.read') ? (
                <span className="mt-1 block text-lamp-expired">الترجمة والتفسير غير مسموحين لهذه المفاتيح؛ النص والتلاوة يعملان.</span>
              ) : null}
            </Notice>
          ) : (
            <Notice tone="error">{result.error}</Notice>
          )}
        </div>
      ) : null}
    </div>
  );
}
