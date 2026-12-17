'use client';

import { useActionState } from 'react';
import { signIn, type FormState } from '@/lib/actions/auth';
import { Button, Field, Input, Notice } from '@/components/ui/primitives';

export function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(signIn, {});
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      <Field label="البريد الإلكتروني" htmlFor="email">
        <Input id="email" name="email" type="email" autoComplete="username" dir="ltr" required />
      </Field>
      <Field label="كلمة المرور" htmlFor="password">
        <Input id="password" name="password" type="password" autoComplete="current-password" dir="ltr" required />
      </Field>
      {state.error ? <Notice tone="error">{state.error}</Notice> : null}
      <Button type="submit" variant="primary" disabled={pending} className="mt-1">
        {pending ? 'جارٍ الدخول…' : 'دخول'}
      </Button>
    </form>
  );
}
