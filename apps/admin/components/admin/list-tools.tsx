import Link from 'next/link';
import type { ReactNode } from 'react';
import { Search } from 'lucide-react';
import { Button, Input, buttonClass } from '@/components/ui/primitives';
import { fmtNumber } from '@/lib/format';

/** GET form: filters live in the URL, so lists are shareable and work without JS. */
export function FilterForm({ children, q, placeholder }: { children?: ReactNode; q?: string; placeholder?: string }) {
  return (
    <form method="get" className="flex flex-wrap items-center gap-2">
      <div className="relative w-full max-w-xs">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
        <Input name="q" defaultValue={q} placeholder={placeholder ?? 'بحث…'} className="ps-9" aria-label="بحث" />
      </div>
      {children}
      <Button type="submit" size="md">
        تصفية
      </Button>
    </form>
  );
}

export function Pager({
  page,
  pageSize,
  total,
  params,
}: {
  page: number;
  pageSize: number;
  total: number;
  params: Record<string, string | undefined>;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v) sp.set(k, v);
    sp.set('page', String(p));
    return `?${sp.toString()}`;
  };
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-mute">
      <span>
        {fmtNumber(total)} نتيجة، صفحة {fmtNumber(page)} من {fmtNumber(pages)}
      </span>
      <div className="flex gap-2">
        {page > 1 ? (
          <Link className={buttonClass('secondary', 'sm')} href={href(page - 1)}>
            السابق
          </Link>
        ) : null}
        {page < pages ? (
          <Link className={buttonClass('secondary', 'sm')} href={href(page + 1)}>
            التالي
          </Link>
        ) : null}
      </div>
    </div>
  );
}

/** Removes characters that would break PostgREST or() / ilike filters. */
export function safeTerm(q: string | undefined): string {
  return (q ?? '').replace(/[,()%*\\]/g, ' ').trim().slice(0, 60);
}
