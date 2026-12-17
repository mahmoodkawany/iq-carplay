'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { BellPlus, Trash, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { cancelNotification, createNotification, deleteNotification } from '@/lib/actions/admin';
import { STATUS_META } from '@/lib/format';
import { Dialog } from '@/components/ui/dialog';
import { Button, Field, Input, Notice, Select, Textarea } from '@/components/ui/primitives';
import { ActionDialog } from '@/components/admin/action-dialog';

const CATEGORY: Record<string, string> = {
  general: 'عام',
  content: 'محتوى جديد',
  subscription: 'الاشتراك',
  renewal: 'التجديد',
};

export function NewNotificationDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [audience, setAudience] = useState<'all' | 'subscriber' | 'status_segment'>('all');
  const [mode, setMode] = useState<'now' | 'schedule' | 'draft'>('now');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const when = String(fd.get('scheduled_at') ?? '');
    setPending(true);
    setError(null);
    const res = await createNotification({
      title,
      body,
      link_url: String(fd.get('link_url') ?? ''),
      image_url: String(fd.get('image_url') ?? ''),
      category: String(fd.get('category') ?? 'general'),
      audience,
      target_ref_no: fd.get('target_ref_no') ? Number(fd.get('target_ref_no')) : null,
      target_statuses: fd.getAll('target_statuses').map(String),
      mode,
      // datetime-local is the admin's local time (Baghdad); the browser converts it to UTC
      scheduled_at: mode === 'schedule' && when ? new Date(when).toISOString() : null,
    });
    setPending(false);
    if (!res.ok) return setError(res.error);
    toast.success(res.message ?? 'تم');
    setOpen(false);
    setTitle('');
    setBody('');
    router.refresh();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      wide
      title="إشعار جديد"
      description="يظهر في صندوق الإشعارات داخل التطبيق، ويعرضه الهاتف كإشعار عند فتح التطبيق أو عند فحصه الدوري. بدون Firebase."
      trigger={<Button variant="primary"><BellPlus /> إشعار جديد</Button>}
    >
      <form onSubmit={submit} className="grid gap-5 md:grid-cols-[1fr_16rem]">
        <div className="flex flex-col gap-4">
          <Field label="العنوان" help={`${title.length} / 120`}>
            <Input value={title} onChange={(e) => setTitle(e.currentTarget.value)} maxLength={120} required />
          </Field>
          <Field label="النص" help={`${body.length} / 1000`}>
            <Textarea value={body} onChange={(e) => setBody(e.currentTarget.value)} maxLength={1000} required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="التصنيف">
              <Select name="category" defaultValue="general">
                {Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <Field label="الجمهور">
              <Select value={audience} onChange={(e) => setAudience(e.currentTarget.value as typeof audience)}>
                <option value="all">كل المشتركين</option>
                <option value="status_segment">حسب حالة الاشتراك</option>
                <option value="subscriber">مشترك واحد</option>
              </Select>
            </Field>
          </div>
          {audience === 'subscriber' ? (
            <Field label="رقم المشترك"><Input name="target_ref_no" type="number" dir="ltr" required /></Field>
          ) : null}
          {audience === 'status_segment' ? (
            <fieldset className="flex flex-wrap gap-x-5 gap-y-2">
              <legend className="mb-2 text-sm text-mute">الحالات</legend>
              {Object.entries(STATUS_META).map(([k, m]) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="target_statuses" value={k} className="accent-blue" /> {m.label}
                </label>
              ))}
            </fieldset>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="رابط عند الضغط (اختياري)" help="https://… أو iqcarplay://…">
              <Input name="link_url" dir="ltr" />
            </Field>
            <Field label="صورة (اختياري)" help="رابط https">
              <Input name="image_url" dir="ltr" />
            </Field>
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">النشر</legend>
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
              {([['now', 'انشر الآن'], ['schedule', 'جدولة'], ['draft', 'احفظ كمسودة']] as const).map(([v, l]) => (
                <label key={v} className="flex items-center gap-2">
                  <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="accent-blue" /> {l}
                </label>
              ))}
            </div>
            {mode === 'schedule' ? (
              <Field label="وقت النشر" help="حسب توقيت جهازك.">
                <Input name="scheduled_at" type="datetime-local" dir="ltr" required />
              </Field>
            ) : null}
          </fieldset>
          {error ? <Notice tone="error">{error}</Notice> : null}
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={pending}>
              {pending ? 'جارٍ الحفظ…' : mode === 'now' ? 'انشر الإشعار' : mode === 'schedule' ? 'جدولة الإشعار' : 'احفظ المسودة'}
            </Button>
          </div>
        </div>

        {/* Preview: how it reads on the phone's notification shade */}
        <div aria-hidden className="hidden md:block">
          <p className="mb-2 text-xs text-mute">معاينة</p>
          <div className="rounded-2xl border border-line bg-asphalt p-3">
            <div className="flex items-center gap-2 text-[11px] text-mute">
              <img src="/brand/iq-carplay-mark.png" alt="" width={16} height={16} className="size-4" /> IQ CarPlay
              <span className="ms-auto">الآن</span>
            </div>
            <p className="mt-2 line-clamp-1 text-sm font-semibold">{title || 'عنوان الإشعار'}</p>
            <p className="mt-0.5 line-clamp-3 text-sm text-mute">{body || 'نص الإشعار يظهر هنا.'}</p>
          </div>
        </div>
      </form>
    </Dialog>
  );
}

export function NotificationRowActions({ id, status }: { id: string; status: string }) {
  return (
    <div className="flex justify-end gap-1">
      {status === 'draft' || status === 'scheduled' ? (
        <ActionDialog
          trigger={<Button size="sm" variant="ghost"><XCircle /> {status === 'draft' ? 'إلغاء' : 'سحب'}</Button>}
          title={status === 'draft' ? 'إلغاء المسودة' : 'سحب الإشعار'}
          description={status === 'draft' ? undefined : 'يختفي من صندوق الإشعارات في التطبيق. ما عرضه الهاتف مسبقاً كإشعار يبقى عليه.'}
          confirmLabel={status === 'draft' ? 'إلغاء المسودة' : 'سحب الإشعار'}
          run={() => cancelNotification(id)}
        />
      ) : null}
      {status === 'draft' || status === 'cancelled' ? (
        <ActionDialog
          trigger={<Button size="sm" variant="ghost" aria-label="حذف"><Trash /></Button>}
          title="حذف الإشعار"
          confirmLabel="حذف الإشعار"
          danger
          run={() => deleteNotification(id)}
        />
      ) : null}
    </div>
  );
}
