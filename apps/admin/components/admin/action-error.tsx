import Link from 'next/link';
import { Settings } from 'lucide-react';
import { Notice } from '@/components/ui/primitives';

/** Error notice; when the server setup is incomplete it links straight to the steps. */
export function ActionError({ text }: { text: string }) {
  const setup = text.includes('إعدادات النظام');
  return (
    <Notice tone="error">
      {text}
      {setup ? (
        <Link href="/admin/settings" className="mt-2 flex w-fit items-center gap-1.5 font-medium text-ink underline">
          <Settings className="size-4" aria-hidden /> افتح إعدادات النظام
        </Link>
      ) : null}
    </Notice>
  );
}
