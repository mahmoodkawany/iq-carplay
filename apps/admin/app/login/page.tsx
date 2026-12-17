import type { Metadata } from 'next';
import { BRAND } from '@iq-carplay/shared';
import { Button, Notice } from '@/components/ui/primitives';
import { signOut } from '@/lib/actions/auth';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'تسجيل الدخول' };

const ERRORS: Record<string, string> = {
  not_admin: 'هذا الحساب ليس حساب مدير نشط. تواصل مع المدير العام.',
  config: 'الخادم غير مُعدّ بعد: أضف متغيرات Supabase في Vercel.',
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ e?: string; next?: string }> }) {
  const { e, next } = await searchParams;
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <span className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl brand-gradient text-lg font-bold text-white">
            IQ
          </span>
          <h1 className="text-2xl font-semibold">{BRAND.name}</h1>
          <p className="mt-1 text-xs tracking-[0.18em] text-mute" dir="ltr">
            {BRAND.tagline}
          </p>
          <p className="mt-0.5 text-sm text-mute">{BRAND.taglineAr}</p>
        </div>
        <div className="rounded-[var(--radius-panel)] border border-line bg-panel p-6">
          <h2 className="mb-5 text-base font-semibold">دخول المدراء</h2>
          {e && ERRORS[e] ? (
            <div className="mb-4">
              <Notice tone="error">{ERRORS[e]}</Notice>
              {e === 'not_admin' ? (
                <form action={signOut} className="mt-3">
                  <Button type="submit" size="sm" variant="ghost">تسجيل الخروج من هذا الحساب</Button>
                </form>
              ) : null}
            </div>
          ) : null}
          <LoginForm next={next ?? '/admin'} />
        </div>
      </div>
    </main>
  );
}
