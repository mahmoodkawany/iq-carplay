'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { UserPlus } from 'lucide-react';
import { createSubscriber } from '@/lib/actions/licensing';
import { GOVERNORATES } from '@/lib/format';
import { Dialog } from '@/components/ui/dialog';
import { Button, Field, Input, Notice, Select, Textarea, buttonClass } from '@/components/ui/primitives';
import { CopyButton } from '@/components/admin/copy-button';
import { ActionError } from '@/components/admin/action-error';

type Plan = { id: string; name_ar: string; is_trial: boolean; duration_days: number; max_devices: number; is_custom: boolean };

export function CreateSubscriberDialog({ plans }: { plans: Plan[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ id: string; code: string } | null>(null);
  const [planId, setPlanId] = useState(plans.find((p) => p.is_trial)?.id ?? plans[0]?.id ?? '');
  const plan = plans.find((p) => p.id === planId);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const num = (k: string) => (fd.get(k) ? Number(fd.get(k)) : null);
    setPending(true);
    setError(null);
    const res = await createSubscriber({
      full_name: String(fd.get('full_name') ?? ''),
      phone: String(fd.get('phone') ?? ''),
      email: String(fd.get('email') ?? ''),
      governorate: String(fd.get('governorate') ?? ''),
      notes: String(fd.get('notes') ?? ''),
      plan_id: planId,
      code_kind: plan?.is_trial ? 'trial' : 'paid',
      max_devices: num('max_devices'),
      duration_days: num('duration_days'),
      unused_valid_days: num('unused_valid_days'),
    });
    setPending(false);
    if (!res.ok) return setError(res.error);
    setResult({ id: res.data!.subscriber_id, code: res.data!.code?.code ?? '' });
    router.refresh();
  }

  function close(o: boolean) {
    setOpen(o);
    if (!o) {
      setResult(null);
      setError(null);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={close}
      wide
      title={result ? 'تمت إضافة المشترك' : 'إضافة مشترك'}
      description={result ? undefined : 'يُنشأ الاشتراك بحالة «بانتظار التفعيل» ويبدأ عند إدخال الكود في التطبيق.'}
      trigger={
        <Button variant="primary">
          <UserPlus /> إضافة مشترك
        </Button>
      }
    >
      {result ? (
        <div className="flex flex-col gap-5">
          <div className="rounded-[var(--radius-panel)] border border-line bg-asphalt p-5 text-center">
            <p className="mb-2 text-sm text-mute">كود التفعيل</p>
            <p className="code-text text-2xl font-semibold text-cyan">{result.code}</p>
          </div>
          <Notice tone="warn">انسخ الكود الآن وسلّمه للمشترك. لا يُحفظ الكود كنص ولن يظهر مرة أخرى.</Notice>
          <div className="flex flex-wrap justify-end gap-2">
            <CopyButton text={result.code} label="نسخ الكود" />
            <Link href={`/admin/subscribers/${result.id}`} className={buttonClass('primary', 'sm')}>
              فتح ملف المشترك
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="اسم المشترك" htmlFor="full_name">
              <Input id="full_name" name="full_name" required minLength={2} />
            </Field>
            <Field label="رقم الهاتف" htmlFor="phone" help="مثل 0770 123 4567">
              <Input id="phone" name="phone" dir="ltr" required />
            </Field>
            <Field label="البريد الإلكتروني (اختياري)" htmlFor="email">
              <Input id="email" name="email" type="email" dir="ltr" />
            </Field>
            <Field label="المحافظة" htmlFor="governorate">
              <Select id="governorate" name="governorate" defaultValue="">
                <option value="">—</option>
                {GOVERNORATES.map((g) => (
                  <option key={g}>{g}</option>
                ))}
              </Select>
            </Field>
            <Field label="نوع الاشتراك" htmlFor="plan">
              <Select id="plan" value={planId} onChange={(e) => setPlanId(e.currentTarget.value)} required>
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name_ar} ({p.duration_days} يوماً)
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="عدد الأجهزة" htmlFor="max_devices" help={`الافتراضي حسب الخطة: ${plan?.max_devices ?? 1}`}>
              <Input id="max_devices" name="max_devices" type="number" min={1} max={10} dir="ltr" />
            </Field>
            <Field label="مدة مخصصة (أيام)" htmlFor="duration_days" help="اتركها فارغة لاستخدام مدة الخطة">
              <Input id="duration_days" name="duration_days" type="number" min={1} max={3660} dir="ltr" />
            </Field>
            <Field label="صلاحية الكود قبل الاستخدام (أيام)" htmlFor="unused_valid_days" help="فارغ = بلا انتهاء">
              <Input id="unused_valid_days" name="unused_valid_days" type="number" min={1} max={3650} dir="ltr" />
            </Field>
            <Field label="ملاحظات الإدارة" htmlFor="notes" className="sm:col-span-2">
              <Textarea id="notes" name="notes" />
            </Field>
          </div>
          {error ? <ActionError text={error} /> : null}
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={pending || !planId}>
              {pending ? 'جارٍ الإضافة…' : 'إضافة وتوليد كود'}
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
