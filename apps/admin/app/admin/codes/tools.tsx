'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, Download, KeyRound, Search } from 'lucide-react';
import { generateCodes, lookupCode, revokeCode } from '@/lib/actions/licensing';
import { CODE_KIND, CODE_STATUS, fmtDateTime } from '@/lib/format';
import { Button, Field, Input, Lamp, Notice, Select, Textarea, Toggle, cn } from '@/components/ui/primitives';
import { ActionDialog } from '@/components/admin/action-dialog';
import { CopyButton } from '@/components/admin/copy-button';
import { ActionError } from '@/components/admin/action-error';

type Plan = { id: string; name_ar: string; is_trial: boolean; duration_days: number; is_renewable: boolean };

export function CodeGenerator({ plans, canExport }: { plans: Plan[]; canExport: boolean }) {
  const router = useRouter();
  const [count, setCount] = useState(10);
  const [kind, setKind] = useState<'trial' | 'paid' | 'renewal'>('trial');
  const usable = plans.filter((p) => (kind === 'trial' ? p.is_trial : !p.is_trial && (kind !== 'renewal' || p.is_renewable)));
  const [planId, setPlanId] = useState('');
  const [csv, setCsv] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const num = (k: string) => (fd.get(k) ? Number(fd.get(k)) : null);
    setPending(true);
    setError(null);
    setCodes(null);
    const res = await generateCodes({
      count,
      kind,
      plan_id: planId || usable[0]?.id || '',
      duration_days: num('duration_days'),
      max_devices: num('max_devices'),
      unused_valid_days: num('unused_valid_days'),
      note: String(fd.get('note') ?? '') || null,
      csv,
    });
    setPending(false);
    if (!res.ok) return setError(res.error);
    setCodes(res.data!.codes.map((c) => c.code));
    if (res.data!.csv) {
      const blob = new Blob([res.data!.csv], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `iq-carplay-codes-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    }
    router.refresh();
  }

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <form onSubmit={submit} className="flex flex-col gap-4 lg:col-span-3">
        <Field label="عدد الأكواد">
          <div className="flex gap-2" role="radiogroup" aria-label="عدد الأكواد">
            {[1, 10, 100].map((n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={count === n}
                onClick={() => setCount(n)}
                className={cn(
                  'h-10 flex-1 rounded-[var(--radius-control)] border text-sm tabular-nums transition-colors',
                  count === n ? 'border-blue bg-blue/12 text-ink' : 'border-line text-mute hover:text-ink',
                )}
              >
                {n}
              </button>
            ))}
          </div>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="نوع الكود">
            <Select value={kind} onChange={(e) => { setKind(e.currentTarget.value as typeof kind); setPlanId(''); }}>
              <option value="trial">فترة مجانية</option>
              <option value="paid">اشتراك مدفوع</option>
              <option value="renewal">تجديد</option>
            </Select>
          </Field>
          <Field label="الخطة">
            <Select value={planId || usable[0]?.id || ''} onChange={(e) => setPlanId(e.currentTarget.value)}>
              {usable.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name_ar} ({p.duration_days} يوماً)
                </option>
              ))}
            </Select>
          </Field>
          <Field label="مدة مخصصة (أيام)" help="فارغ = مدة الخطة">
            <Input name="duration_days" type="number" min={1} max={3660} dir="ltr" />
          </Field>
          <Field label="عدد الأجهزة" help="فارغ = حسب الخطة">
            <Input name="max_devices" type="number" min={1} max={10} dir="ltr" />
          </Field>
          <Field label="صلاحية الكود قبل الاستخدام (أيام)" help="فارغ = بلا انتهاء" className="sm:col-span-2">
            <Input name="unused_valid_days" type="number" min={1} max={3650} dir="ltr" />
          </Field>
          <Field label="ملاحظة (مثل اسم الموزع)" className="sm:col-span-2">
            <Textarea name="note" className="min-h-16" />
          </Field>
        </div>
        {canExport ? <Toggle label="تنزيل الأكواد كملف CSV أيضاً" checked={csv} onChange={(e) => setCsv(e.currentTarget.checked)} /> : null}
        {error ? <ActionError text={error} /> : null}
        <div>
          <Button type="submit" variant="primary" disabled={pending || usable.length === 0}>
            <KeyRound /> {pending ? 'جارٍ التوليد…' : `توليد ${count} ${count === 1 ? 'كود' : 'أكواد'}`}
          </Button>
        </div>
      </form>

      <div className="lg:col-span-2">
        {codes ? (
          <div className="flex h-full flex-col gap-3 rounded-[var(--radius-panel)] border border-line bg-asphalt p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">{codes.length} {codes.length === 1 ? 'كود جديد' : 'أكواد جديدة'}</p>
              <CopyButton text={codes.join('\n')} label="نسخ الكل" />
            </div>
            <ol className="max-h-80 overflow-y-auto rounded-md border border-line/60 p-2 text-sm">
              {codes.map((c) => (
                <li key={c} className="code-text py-1 text-center text-cyan">
                  {c}
                </li>
              ))}
            </ol>
            <Notice tone="warn">
              {csv ? <><Download className="me-1 inline size-4" />نُزّل ملف CSV. </> : null}
              انسخ الأكواد الآن. لا تُحفظ كنص ولن تظهر مرة أخرى.
            </Notice>
          </div>
        ) : (
          <div className="flex h-full items-center justify-center rounded-[var(--radius-panel)] border border-dashed border-line p-6 text-center text-sm text-mute">
            تظهر الأكواد هنا مرة واحدة بعد التوليد. يُخزَّن في قاعدة البيانات بصمة مشفرة فقط وآخر 4 رموز للتعرّف.
          </div>
        )}
      </div>
    </div>
  );
}

export function CodeLookup() {
  const [code, setCode] = useState('');
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    const res = await lookupCode(code);
    if (!res.ok) return setError(res.error);
    setResult(res.data!.code);
  }

  const status = result ? CODE_STATUS[String(result.status)] : null;
  return (
    <div className="flex flex-col gap-3">
      <form onSubmit={submit} className="flex gap-2">
        <Input value={code} onChange={(e) => setCode(e.currentTarget.value)} placeholder="XXXX-XXXX-XXXX" dir="ltr" className="code-text" aria-label="الكود" />
        <Button type="submit"><Search /> بحث</Button>
      </form>
      {error ? <ActionError text={error} /> : null}
      {result && status ? (
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <dt className="text-mute">الحالة</dt>
          <dd><Lamp color={status.color} label={status.label} /></dd>
          <dt className="text-mute">النوع</dt>
          <dd>{CODE_KIND[String(result.kind)]}</dd>
          <dt className="text-mute">أُنشئ</dt>
          <dd>{fmtDateTime(String(result.created_at))}</dd>
          <dt className="text-mute">استُخدم</dt>
          <dd>{fmtDateTime(result.redeemed_at as string | null)}</dd>
          {result.subscriber_id ? (
            <>
              <dt className="text-mute">المشترك</dt>
              <dd>
                <a className="text-cyan hover:underline" href={`/admin/subscribers/${String(result.subscriber_id)}`}>فتح الملف</a>
              </dd>
            </>
          ) : null}
        </dl>
      ) : null}
    </div>
  );
}

export function RevokeCodeButton({ id }: { id: string }) {
  return (
    <ActionDialog
      trigger={<Button size="sm" variant="ghost" aria-label="إلغاء الكود"><Ban /></Button>}
      title="إلغاء الكود"
      description="لا يمكن استخدام الكود بعد الإلغاء. إن كان مستخدماً، يبقى الاشتراك كما هو لكن لا يمكن إعادة الدخول به."
      confirmLabel="إلغاء الكود"
      danger
      reasonLabel="السبب"
      run={(reason) => revokeCode(id, reason)}
    />
  );
}
