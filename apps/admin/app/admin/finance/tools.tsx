'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { RotateCcw, Wallet, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { findSubscriber, recordPayment, setPaymentStatus } from '@/lib/actions/licensing';
import { PAYMENT_METHOD } from '@/lib/format';
import { Dialog } from '@/components/ui/dialog';
import { Button, Field, Input, Notice, Select, Textarea, cn } from '@/components/ui/primitives';
import { ActionDialog } from '@/components/admin/action-dialog';

type Plan = { id: string; name_ar: string; is_trial: boolean };
type Sub = { id: string; ref_no: number; full_name: string | null; phone: string | null };

export function NewPaymentDialog({ plans }: { plans: Plan[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const [found, setFound] = useState<Sub[]>([]);
  const [chosen, setChosen] = useState<Sub | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function search() {
    const r = await findSubscriber(term);
    if (r.ok) setFound(r.data ?? []);
    else setError(r.error);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!chosen) return setError('اختر المشترك أولاً.');
    const fd = new FormData(e.currentTarget);
    const res = await recordPayment({
      subscriber_id: chosen.id,
      amount_iqd: Number(fd.get('amount_iqd')),
      amount_usd: fd.get('amount_usd') ? Number(fd.get('amount_usd')) : null,
      method: String(fd.get('method')),
      plan_id: String(fd.get('plan_id') || '') || null,
      reference: String(fd.get('reference') ?? ''),
      notes: String(fd.get('notes') ?? ''),
    });
    if (!res.ok) return setError(res.error);
    toast.success(res.message ?? 'تم');
    setOpen(false);
    setChosen(null);
    setFound([]);
    setTerm('');
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen} title="تسجيل دفعة" wide trigger={<Button variant="primary"><Wallet /> تسجيل دفعة</Button>}>
      <div className="flex flex-col gap-4">
        <Field label="المشترك" help="ابحث برقم المشترك أو الهاتف أو الاسم">
          <div className="flex gap-2">
            <Input value={term} onChange={(e) => setTerm(e.currentTarget.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), search())} />
            <Button onClick={search}>بحث</Button>
          </div>
        </Field>
        {found.length ? (
          <ul className="flex flex-col gap-1">
            {found.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setChosen(s)}
                  className={cn(
                    'flex w-full items-center justify-between rounded-md border px-3 py-2 text-sm',
                    chosen?.id === s.id ? 'border-blue bg-blue/10' : 'border-line hover:border-line-strong',
                  )}
                >
                  <span>{s.full_name ?? 'بدون اسم'} <span className="text-mute">رقم {s.ref_no}</span></span>
                  <span dir="ltr" className="text-mute">{s.phone}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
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
          {error ? <Notice tone="error">{error}</Notice> : null}
          <div className="flex justify-end">
            <Button type="submit" variant="primary" disabled={!chosen}>تسجيل الدفعة</Button>
          </div>
        </form>
      </div>
    </Dialog>
  );
}

export function PaymentStatusButtons({ id }: { id: string }) {
  return (
    <div className="flex justify-end gap-1">
      <ActionDialog
        trigger={<Button size="sm" variant="ghost"><RotateCcw /> استرداد</Button>}
        title="تسجيل استرداد"
        description="يُطرح المبلغ من الإيرادات ويبقى السجل الأصلي ظاهراً."
        confirmLabel="تسجيل الاسترداد"
        reasonLabel="السبب"
        reasonRequired
        run={(reason) => setPaymentStatus(id, 'refunded', reason)}
      />
      <ActionDialog
        trigger={<Button size="sm" variant="ghost"><XCircle /> إلغاء</Button>}
        title="إلغاء الدفعة"
        description="للدفعات المسجلة بالخطأ. تُستبعد من الإيرادات."
        confirmLabel="إلغاء الدفعة"
        danger
        reasonLabel="السبب"
        reasonRequired
        run={(reason) => setPaymentStatus(id, 'void', reason)}
      />
    </div>
  );
}
