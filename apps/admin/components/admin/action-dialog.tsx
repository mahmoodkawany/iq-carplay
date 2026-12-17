'use client';

import { useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Dialog } from '@/components/ui/dialog';
import { Button, Field, Notice, Textarea } from '@/components/ui/primitives';
import type { ActionResult } from '@/lib/actions/result';

/**
 * Button → confirmation dialog (optional reason) → server action → toast + refresh.
 * The confirm label repeats the action's name so the result toast matches it.
 */
export function ActionDialog({
  trigger,
  title,
  description,
  confirmLabel,
  danger,
  reasonLabel,
  reasonRequired,
  children,
  run,
}: {
  trigger: ReactNode;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  reasonLabel?: string;
  reasonRequired?: boolean;
  children?: ReactNode;
  run: (reason: string) => Promise<ActionResult<unknown>>;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function confirm() {
    if (reasonRequired && !reason.trim()) return setError('اكتب السبب.');
    setPending(true);
    setError(null);
    const res = await run(reason.trim());
    setPending(false);
    if (!res.ok) return setError(res.error);
    toast.success(res.message ?? 'تم');
    setOpen(false);
    setReason('');
    router.refresh();
  }

  return (
    <Dialog open={open} onOpenChange={setOpen} title={title} description={description} trigger={trigger}>
      <div className="flex flex-col gap-4">
        {children}
        {reasonLabel ? (
          <Field label={reasonLabel}>
            <Textarea value={reason} onChange={(e) => setReason(e.currentTarget.value)} className="min-h-20" />
          </Field>
        ) : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        <div className="flex justify-end gap-2">
          <Button onClick={() => setOpen(false)}>إلغاء</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={confirm} disabled={pending}>
            {pending ? 'جارٍ التنفيذ…' : confirmLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
