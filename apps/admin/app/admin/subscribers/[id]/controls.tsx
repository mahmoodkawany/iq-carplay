'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowRightLeft, Ban, CalendarPlus, KeyRound, Pause, Pencil, Play, RotateCcw, Wallet, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import {
  archiveSubscriber, changePeriod, generateCodes, recordPayment, resetDevice, setDeviceBlocked,
  setSubscriptionState, updateSubscriber,
} from '@/lib/actions/licensing';
import { GOVERNORATES, PAYMENT_METHOD } from '@/lib/format';
import { Dialog } from '@/components/ui/dialog';
import { Button, Field, Input, Notice, Select, Textarea } from '@/components/ui/primitives';
import { ActionDialog } from '@/components/admin/action-dialog';
import { CopyButton } from '@/components/admin/copy-button';
import { ActionError } from '@/components/admin/action-error';

type Plan = { id: string; name_ar: string; is_trial: boolean; duration_days: number; is_renewable: boolean };

// ---------------------------------------------------------------------------
// Period: renew / extend / adjust
// ---------------------------------------------------------------------------
export function PeriodDialog({
  subscriptionId, subscriberId, plans, currentPlanId,
}: { subscriptionId: string; subscriberId: string; plans: Plan[]; currentPlanId: string }) {
  const router = useRouter();
  const paid = plans.filter((p) => !p.is_trial);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'renewal' | 'extension' | 'admin_adjustment'>('renewal');
  const [planId, setPlanId] = useState(paid.find((p) => p.id === currentPlanId)?.id ?? paid[0]?.id ?? '');
  const [days, setDays] = useState<string>(String(paid.find((p) => p.id === planId)?.duration_days ?? 30));
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const res = await changePeriod({
      subscription_id: subscriptionId,
      subscriber_id: subscriberId,
      days: Number(days),
      kind,
      plan_id: kind === 'renewal' ? planId : null,
      note,
    });
    setPending(false);
    if (!res.ok) return setError(res.error);
    toast.success(res.message ?? 'تم');
    setOpen(false);
    router.refresh();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      title="تجديد أو تمديد الاشتراك"
      description="التجديد والتمديد يبدآن من تاريخ الانتهاء الحالي أو من اليوم إن كان منتهياً، فلا تضيع الأيام المتبقية."
      trigger={
        <Button variant="primary" size="sm">
          <CalendarPlus /> تجديد أو تمديد
        </Button>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="نوع العملية">
          <Select value={kind} onChange={(e) => setKind(e.currentTarget.value as typeof kind)}>
            <option value="renewal">تجديد مدفوع (ينهي الفترة التجريبية)</option>
            <option value="extension">تمديد مجاني (تعويض)</option>
            <option value="admin_adjustment">تعديل إداري (+/− أيام)</option>
          </Select>
        </Field>
        {kind === 'renewal' ? (
          <Field label="الخطة">
            <Select
              value={planId}
              onChange={(e) => {
                setPlanId(e.currentTarget.value);
                const p = paid.find((x) => x.id === e.currentTarget.value);
                if (p) setDays(String(p.duration_days));
              }}
            >
              {paid.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name_ar}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field label="عدد الأيام" help={kind === 'admin_adjustment' ? 'رقم سالب لإنقاص المدة' : undefined}>
          <Input type="number" dir="ltr" value={days} onChange={(e) => setDays(e.currentTarget.value)} required />
        </Field>
        <Field label="ملاحظة">
          <Textarea value={note} onChange={(e) => setNote(e.currentTarget.value)} className="min-h-16" />
        </Field>
        {kind === 'renewal' ? (
          <Notice tone="info">سجّل الدفعة من «تسجيل دفعة» حتى تظهر في التقارير المالية.</Notice>
        ) : null}
        {error ? <ActionError text={error} /> : null}
        <div className="flex justify-end">
          <Button type="submit" variant="primary" disabled={pending}>
            {kind === 'renewal' ? 'تجديد الاشتراك' : kind === 'extension' ? 'تمديد الاشتراك' : 'تعديل المدة'}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// State: suspend / reactivate / revoke
// ---------------------------------------------------------------------------
export function StateButtons({
  subscriptionId, subscriberId, licenseStatus, isSuper,
}: { subscriptionId: string; subscriberId: string; licenseStatus: string | null; isSuper: boolean }) {
  const run = (action: 'suspend' | 'reactivate' | 'revoke') => (reason: string) =>
    setSubscriptionState({ subscription_id: subscriptionId, subscriber_id: subscriberId, action, reason });

  return (
    <>
      {licenseStatus === 'active' || licenseStatus === null ? (
        <ActionDialog
          trigger={<Button size="sm"><Pause /> إيقاف مؤقت</Button>}
          title="إيقاف الاشتراك مؤقتاً"
          description="يتوقف الوصول للمحتوى المدفوع فوراً وتبقى الأجهزة مرتبطة. يمكن إعادة التفعيل لاحقاً."
          confirmLabel="إيقاف الاشتراك"
          reasonLabel="السبب"
          run={run('suspend')}
        />
      ) : null}
      {licenseStatus === 'suspended' || (licenseStatus === 'revoked' && isSuper) ? (
        <ActionDialog
          trigger={<Button size="sm"><Play /> إعادة التفعيل</Button>}
          title="إعادة تفعيل الاشتراك"
          confirmLabel="إعادة التفعيل"
          reasonLabel="ملاحظة"
          run={run('reactivate')}
        />
      ) : null}
      {licenseStatus !== 'revoked' ? (
        <ActionDialog
          trigger={<Button size="sm" variant="danger"><XCircle /> إلغاء الترخيص</Button>}
          title="إلغاء الترخيص"
          description="تنتهي كل جلسات الأجهزة فوراً، ولا يمكن استخدام الكود مرة أخرى. إعادة التفعيل بعدها تتطلب المدير العام."
          confirmLabel="إلغاء الترخيص"
          danger
          reasonLabel="السبب"
          reasonRequired
          run={run('revoke')}
        />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Devices
// ---------------------------------------------------------------------------
export function DeviceButtons({
  licenseId, deviceId, path, blocked, canManage,
}: { licenseId: string; deviceId: string; path: string; blocked: boolean; canManage: boolean }) {
  if (!canManage) return null;
  return (
    <div className="flex flex-wrap justify-end gap-1">
      <ActionDialog
        trigger={<Button size="sm" variant="ghost"><ArrowRightLeft /> نقل</Button>}
        title="نقل الاشتراك إلى جهاز جديد"
        description="يخرج هذا الجهاز من الاشتراك ويتحرر مكانه. بعد ذلك يُدخل المشترك نفس كود التفعيل على الجهاز الجديد دون تغيير مدة الاشتراك."
        confirmLabel="تحرير الجهاز للنقل"
        reasonLabel="ملاحظة"
        run={(reason) => resetDevice({ license_id: licenseId, device_id: deviceId, transfer: true, reason, path })}
      />
      <ActionDialog
        trigger={<Button size="sm" variant="ghost"><RotateCcw /> إعادة تعيين</Button>}
        title="إعادة تعيين الجهاز"
        description="يُسجَّل خروج هذا الجهاز من الاشتراك."
        confirmLabel="إعادة تعيين الجهاز"
        reasonLabel="السبب"
        run={(reason) => resetDevice({ license_id: licenseId, device_id: deviceId, transfer: false, reason, path })}
      />
      <ActionDialog
        trigger={<Button size="sm" variant="ghost"><Ban /> {blocked ? 'إلغاء الحظر' : 'حظر'}</Button>}
        title={blocked ? 'إلغاء حظر الجهاز' : 'حظر الجهاز'}
        description={blocked ? undefined : 'يُمنع هذا الجهاز من التفعيل بأي كود، وتنتهي جلساته الحالية.'}
        confirmLabel={blocked ? 'إلغاء الحظر' : 'حظر الجهاز'}
        danger={!blocked}
        reasonLabel="السبب"
        run={(reason) => setDeviceBlocked({ device_id: deviceId, blocked: !blocked, reason, path })}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Code for this subscriber
// ---------------------------------------------------------------------------
export function SubscriberCodeDialog({ subscriberId, plans, started }: { subscriberId: string; plans: Plan[]; started: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'renewal' | 'paid' | 'recovery' | 'trial'>(started ? 'renewal' : 'paid');
  const available = plans.filter((p) => (kind === 'trial' ? p.is_trial : !p.is_trial && (kind !== 'renewal' || p.is_renewable)));
  const [planId, setPlanId] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const res = await generateCodes({
      count: 1,
      kind: kind === 'recovery' ? 'renewal' : kind,
      plan_id: planId || available[0]?.id || '',
      subscriber_id: subscriberId,
      duration_days: kind === 'recovery' ? 0 : null,
      note: kind === 'recovery' ? 'كود استعادة / نقل' : null,
    });
    setPending(false);
    if (!res.ok) return setError(res.error);
    setCode(res.data!.codes[0]?.code ?? null);
    router.refresh();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setCode(null);
      }}
      title="كود جديد لهذا المشترك"
      trigger={<Button size="sm"><KeyRound /> كود جديد</Button>}
    >
      {code ? (
        <div className="flex flex-col gap-4">
          <p className="code-text rounded-[var(--radius-panel)] border border-line bg-asphalt p-5 text-center text-2xl font-semibold text-cyan">
            {code}
          </p>
          <Notice tone="warn">انسخ الكود الآن. لن يظهر مرة أخرى.</Notice>
          <div className="flex justify-end">
            <CopyButton text={code} label="نسخ الكود" />
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="نوع الكود">
            <Select value={kind} onChange={(e) => { setKind(e.currentTarget.value as typeof kind); setPlanId(''); }}>
              {started ? <option value="renewal">تجديد (يُدخل من صفحة «اشتراكي» في التطبيق)</option> : null}
              <option value="paid">اشتراك مدفوع</option>
              {started ? <option value="recovery">استعادة / نقل (يربط جهازاً دون تغيير المدة)</option> : null}
              {!started ? <option value="trial">فترة مجانية</option> : null}
            </Select>
          </Field>
          {kind !== 'recovery' ? (
            <Field label="الخطة">
              <Select value={planId || available[0]?.id || ''} onChange={(e) => setPlanId(e.currentTarget.value)}>
                {available.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name_ar} ({p.duration_days} يوماً)
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          {error ? <ActionError text={error} /> : null}
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={pending}>
              توليد الكود
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}

// ---------------------------------------------------------------------------
// Edit / archive / payment
// ---------------------------------------------------------------------------
export function EditSubscriberDialog({
  id, initial,
}: { id: string; initial: { full_name: string; phone: string; email: string; governorate: string; admin_notes: string } }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await updateSubscriber(id, {
      full_name: String(fd.get('full_name') ?? ''),
      phone: String(fd.get('phone') ?? ''),
      email: String(fd.get('email') ?? ''),
      governorate: String(fd.get('governorate') ?? ''),
      admin_notes: String(fd.get('admin_notes') ?? ''),
    });
    if (!res.ok) return setError(res.error);
    toast.success(res.message ?? 'تم الحفظ');
    setOpen(false);
    router.refresh();
  }
  return (
    <Dialog open={open} onOpenChange={setOpen} title="تعديل بيانات المشترك" wide trigger={<Button size="sm"><Pencil /> تعديل</Button>}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="الاسم"><Input name="full_name" defaultValue={initial.full_name} /></Field>
          <Field label="الهاتف"><Input name="phone" dir="ltr" defaultValue={initial.phone} /></Field>
          <Field label="البريد الإلكتروني"><Input name="email" dir="ltr" defaultValue={initial.email} /></Field>
          <Field label="المحافظة">
            <Select name="governorate" defaultValue={initial.governorate}>
              <option value="">—</option>
              {GOVERNORATES.map((g) => <option key={g}>{g}</option>)}
            </Select>
          </Field>
          <Field label="ملاحظات الإدارة" className="sm:col-span-2">
            <Textarea name="admin_notes" defaultValue={initial.admin_notes} />
          </Field>
        </div>
        {error ? <ActionError text={error} /> : null}
        <div className="flex justify-end"><Button type="submit" variant="primary">حفظ التعديلات</Button></div>
      </form>
    </Dialog>
  );
}

export function ArchiveButton({ id, archived }: { id: string; archived: boolean }) {
  return (
    <ActionDialog
      trigger={<Button size="sm" variant="ghost">{archived ? 'استعادة من الأرشيف' : 'أرشفة'}</Button>}
      title={archived ? 'استعادة المشترك' : 'أرشفة المشترك'}
      description={archived ? undefined : 'يختفي المشترك من القوائم وتبقى سجلاته. لا تمكن أرشفة اشتراك فعال؛ أوقفه أو ألغِه أولاً.'}
      confirmLabel={archived ? 'استعادة' : 'أرشفة'}
      run={() => archiveSubscriber(id, !archived)}
    />
  );
}

export function PaymentDialog({ subscriberId, plans, path }: { subscriberId: string; plans: Plan[]; path: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await recordPayment({
      subscriber_id: subscriberId,
      amount_iqd: Number(fd.get('amount_iqd')),
      amount_usd: fd.get('amount_usd') ? Number(fd.get('amount_usd')) : null,
      method: String(fd.get('method')),
      plan_id: String(fd.get('plan_id') || '') || null,
      reference: String(fd.get('reference') ?? ''),
      notes: String(fd.get('notes') ?? ''),
      path,
    });
    if (!res.ok) return setError(res.error);
    toast.success(res.message ?? 'تم');
    setOpen(false);
    router.refresh();
  }
  return (
    <Dialog open={open} onOpenChange={setOpen} title="تسجيل دفعة" trigger={<Button size="sm"><Wallet /> تسجيل دفعة</Button>}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="المبلغ بالدينار"><Input name="amount_iqd" type="number" min={0} dir="ltr" required /></Field>
          <Field label="المبلغ بالدولار (اختياري)"><Input name="amount_usd" type="number" min={0} step="0.01" dir="ltr" /></Field>
          <Field label="طريقة الدفع">
            <Select name="method" defaultValue="cash">
              {Object.entries(PAYMENT_METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="الخطة">
            <Select name="plan_id" defaultValue="">
              <option value="">—</option>
              {plans.filter((p) => !p.is_trial).map((p) => <option key={p.id} value={p.id}>{p.name_ar}</option>)}
            </Select>
          </Field>
          <Field label="رقم مرجعي" className="sm:col-span-2"><Input name="reference" dir="ltr" /></Field>
          <Field label="ملاحظات" className="sm:col-span-2"><Textarea name="notes" className="min-h-16" /></Field>
        </div>
        {error ? <ActionError text={error} /> : null}
        <div className="flex justify-end"><Button type="submit" variant="primary">تسجيل الدفعة</Button></div>
      </form>
    </Dialog>
  );
}
