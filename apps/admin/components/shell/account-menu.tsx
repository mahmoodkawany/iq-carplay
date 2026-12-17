'use client';

import { useActionState, useEffect, useState } from 'react';
import { KeyRound, LogOut } from 'lucide-react';
import { toast } from 'sonner';
import { changePassword, signOut, type FormState } from '@/lib/actions/auth';
import { Dialog } from '@/components/ui/dialog';
import { Button, Field, Input, Notice } from '@/components/ui/primitives';

export function AccountMenu({ name, role, email }: { name: string; role: string; email: string }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState<FormState, FormData>(changePassword, {});

  useEffect(() => {
    if (state.ok) {
      toast.success(state.ok);
      setOpen(false);
    }
  }, [state]);

  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-end leading-tight sm:block">
        <p className="text-sm font-medium">{name}</p>
        <p className="text-xs text-mute">
          {role} <span className="text-faint">({email})</span>
        </p>
      </div>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="تغيير كلمة المرور"
        trigger={
          <Button variant="ghost" size="sm" aria-label="تغيير كلمة المرور">
            <KeyRound />
          </Button>
        }
      >
        <form action={action} className="flex flex-col gap-4">
          <Field label="كلمة المرور الجديدة" help="10 أحرف على الأقل.">
            <Input name="password" type="password" autoComplete="new-password" dir="ltr" required minLength={10} />
          </Field>
          <Field label="تأكيد كلمة المرور">
            <Input name="confirm" type="password" autoComplete="new-password" dir="ltr" required minLength={10} />
          </Field>
          {state.error ? <Notice tone="error">{state.error}</Notice> : null}
          <Button type="submit" variant="primary" disabled={pending}>
            حفظ كلمة المرور
          </Button>
        </form>
      </Dialog>
      <form action={signOut}>
        <Button type="submit" variant="ghost" size="sm" aria-label="تسجيل الخروج">
          <LogOut />
        </Button>
      </form>
    </div>
  );
}
