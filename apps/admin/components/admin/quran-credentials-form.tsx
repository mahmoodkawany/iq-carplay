'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, Trash } from 'lucide-react';
import { toast } from 'sonner';
import { clearQuranCredentials, saveQuranCredentials } from '@/lib/actions/quran';
import { Button, Field, Input, Notice, Select } from '@/components/ui/primitives';
import { ActionDialog } from './action-dialog';

const DEFAULT_SCOPES = 'content.quran.read content.audio.read content.translations.read content.tafsirs.read';

export function QuranCredentialsForm({
  hasSaved,
  environment,
  scopes,
}: {
  hasSaved: boolean;
  environment: 'prelive' | 'production';
  scopes: string;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fd = new FormData(form);
    setPending(true);
    setError(null);
    const res = await saveQuranCredentials({
      client_id: String(fd.get('client_id') ?? ''),
      client_secret: String(fd.get('client_secret') ?? ''),
      environment: String(fd.get('environment')) as 'prelive' | 'production',
      scopes: String(fd.get('scopes') ?? ''),
    });
    setPending(false);
    if (!res.ok) return setError(res.error);
    form.reset(); // the secret never stays in the page
    toast.success(res.message ?? 'حُفظت');
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" autoComplete="off">
      <Field label="Client ID" help={hasSaved ? 'اتركه فارغاً للإبقاء على المحفوظ' : undefined}>
        <Input name="client_id" dir="ltr" required={!hasSaved} autoComplete="off" spellCheck={false} />
      </Field>
      <Field label="Client Secret" help={hasSaved ? 'اتركه فارغاً للإبقاء على المحفوظ. لا يُعرض مرة أخرى بعد الحفظ.' : 'يُشفَّر قبل حفظه ولا يُعرض مرة أخرى.'}>
        <Input name="client_secret" type="password" dir="ltr" required={!hasSaved} autoComplete="new-password" spellCheck={false} />
      </Field>
      <Field label="البيئة" help="مفاتيح التجربة تعمل مع prelive فقط، ومفاتيح الإنتاج مع production.">
        <Select name="environment" defaultValue={environment}>
          <option value="prelive">تجريبية (prelive)</option>
          <option value="production">إنتاج (production)</option>
        </Select>
      </Field>
      {showAdvanced ? (
        <Field label="الصلاحيات (scopes)" help="مفصولة بمسافة. إن لم تُمنح الترجمة والتفسير يعمل النص والتلاوة وحدهما.">
          <Input name="scopes" dir="ltr" defaultValue={scopes || DEFAULT_SCOPES} />
        </Field>
      ) : (
        <button type="button" onClick={() => setShowAdvanced(true)} className="self-start text-xs text-mute underline">
          إعدادات متقدمة
        </button>
      )}
      {error ? <Notice tone="error">{error}</Notice> : null}
      <div className="flex items-center justify-between gap-2">
        <Button type="submit" variant="primary" disabled={pending}>
          <KeyRound /> {pending ? 'جارٍ الحفظ…' : 'حفظ المفاتيح'}
        </Button>
        {hasSaved ? (
          <ActionDialog
            trigger={<Button variant="ghost" size="sm"><Trash /> حذف المفاتيح</Button>}
            title="حذف مفاتيح Quran Foundation"
            description="يتوقف قسم القرآن في التطبيق حتى تُضاف مفاتيح جديدة."
            confirmLabel="حذف المفاتيح"
            danger
            run={() => clearQuranCredentials()}
          />
        ) : null}
      </div>
    </form>
  );
}
