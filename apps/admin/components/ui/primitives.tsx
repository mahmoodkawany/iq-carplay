import Link from 'next/link';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { cloneElement, isValidElement, useId, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { STATUS_META } from '@/lib/format';
import type { SubscriptionStatus } from '@iq-carplay/shared';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md';

const variants: Record<Variant, string> = {
  primary: 'brand-gradient text-white font-semibold hover:brightness-110 disabled:opacity-50',
  secondary: 'bg-panel-2 text-ink border border-line hover:border-line-strong disabled:opacity-50',
  ghost: 'text-mute hover:text-ink hover:bg-panel-2 disabled:opacity-40',
  danger: 'bg-lamp-revoked/12 text-lamp-revoked border border-lamp-revoked/40 hover:bg-lamp-revoked/20 disabled:opacity-50',
};
const sizes: Record<Size, string> = {
  sm: 'h-8 px-3 text-sm gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
};

export function buttonClass(variant: Variant = 'secondary', size: Size = 'md', extra?: string) {
  return cn(
    'inline-flex items-center justify-center whitespace-nowrap rounded-[var(--radius-control)] transition-colors disabled:cursor-not-allowed [&_svg]:size-4 [&_svg]:shrink-0',
    variants[variant],
    sizes[size],
    extra,
  );
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className,
  ...props
}: ComponentProps<'button'> & { variant?: Variant; size?: Size }) {
  return <button type={props.type ?? 'button'} className={buttonClass(variant, size, className)} {...props} />;
}

export function ButtonLink({
  variant = 'secondary',
  size = 'md',
  className,
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...props} />;
}

// ---------------------------------------------------------------------------
// Form controls
// ---------------------------------------------------------------------------
const control =
  'w-full rounded-[var(--radius-control)] border border-line bg-asphalt px-3 text-sm text-ink placeholder:text-faint focus:border-blue focus:outline-none disabled:opacity-60';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(control, 'h-10', className)} {...props} />;
}

export function Textarea({ className, ...props }: ComponentProps<'textarea'>) {
  return <textarea className={cn(control, 'min-h-24 py-2 leading-relaxed', className)} {...props} />;
}

export function Select({ className, children, ...props }: ComponentProps<'select'>) {
  return (
    <select className={cn(control, 'h-10 pe-8', className)} {...props}>
      {children}
    </select>
  );
}

const FORM_CONTROLS = new Set<unknown>([Input, Textarea, Select, 'input', 'textarea', 'select']);

export function Label({ className, ...props }: ComponentProps<'label'>) {
  return <label className={cn('text-sm font-medium text-ink', className)} {...props} />;
}

export function Field({
  label,
  help,
  htmlFor,
  children,
  className,
}: {
  label: ReactNode;
  help?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}) {
  // Associate the label (and help text) with a single form control child, so screen
  // readers announce it and clicking the label focuses the control.
  const autoId = useId();
  let id = htmlFor;
  let control = children;
  const helpId = help ? `${autoId}-help` : undefined;
  if (isValidElement(children) && FORM_CONTROLS.has(children.type as never)) {
    const el = children as ReactElement<{ id?: string; 'aria-describedby'?: string }>;
    id = el.props.id ?? htmlFor ?? autoId;
    control = cloneElement(el, { id, 'aria-describedby': el.props['aria-describedby'] ?? helpId });
  }
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
      {control}
      {help ? <p id={helpId} className="text-xs text-mute">{help}</p> : null}
    </div>
  );
}

/** Checkbox styled as a toggle; works inside plain <form> posts. */
export function Toggle({ label, className, ...props }: ComponentProps<'input'> & { label: ReactNode }) {
  return (
    <label className={cn('inline-flex cursor-pointer items-center gap-2.5 text-sm select-none', className)}>
      <input type="checkbox" className="peer sr-only" {...props} />
      <span className="relative h-5 w-9 rounded-full bg-line transition-colors peer-checked:bg-blue peer-focus-visible:outline-2 peer-focus-visible:outline-blue after:absolute after:top-0.5 after:start-0.5 after:size-4 after:rounded-full after:bg-ink after:transition-transform peer-checked:after:-translate-x-4" />
      <span>{label}</span>
    </label>
  );
}

// ---------------------------------------------------------------------------
// Layout pieces
// ---------------------------------------------------------------------------
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description ? <p className="mt-1 max-w-[70ch] text-sm text-mute">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function Panel({
  title,
  description,
  actions,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn('rounded-[var(--radius-panel)] border border-line bg-panel', className)}>
      {title || actions ? (
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div>
            {title ? <h2 className="text-base font-semibold">{title}</h2> : null}
            {description ? <p className="text-xs text-mute">{description}</p> : null}
          </div>
          {actions ? <div className="flex items-center gap-2">{actions}</div> : null}
        </header>
      ) : null}
      <div className={cn('p-5', bodyClassName)}>{children}</div>
    </section>
  );
}

export function Empty({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
      <p className="font-medium">{title}</p>
      {children ? <div className="max-w-[48ch] text-sm text-mute">{children}</div> : null}
    </div>
  );
}

export function Notice({
  tone = 'info',
  children,
  className,
}: {
  tone?: 'info' | 'warn' | 'error' | 'ok';
  children: ReactNode;
  className?: string;
}) {
  const tones = {
    info: 'border-blue/40 bg-blue/8 text-ink',
    warn: 'border-lamp-expired/40 bg-lamp-expired/8 text-ink',
    error: 'border-lamp-revoked/40 bg-lamp-revoked/8 text-ink',
    ok: 'border-lamp-active/40 bg-lamp-active/8 text-ink',
  };
  return (
    <div role={tone === 'error' ? 'alert' : undefined} className={cn('rounded-[var(--radius-control)] border px-4 py-3 text-sm', tones[tone], className)}>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------
export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  );
}
export function TH({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <th className={cn('border-b border-line px-4 py-2.5 text-start text-xs font-medium whitespace-nowrap text-mute', className)}>
      {children}
    </th>
  );
}
export function TD({ children, className, colSpan, title }: { children?: ReactNode; className?: string; colSpan?: number; title?: string }) {
  return (
    <td colSpan={colSpan} title={title} className={cn('border-b border-line/60 px-4 py-3 align-middle', className)}>
      {children}
    </td>
  );
}
export function TR({ children, className }: { children: ReactNode; className?: string }) {
  return <tr className={cn('hover:bg-panel-2/60', className)}>{children}</tr>;
}

// ---------------------------------------------------------------------------
// Status lamps — the signature element
// ---------------------------------------------------------------------------
export function Lamp({ color, label, className }: { color: string; label: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 whitespace-nowrap', className)}>
      <span className={cn('lamp', color)} aria-hidden />
      <span className="text-ink">{label}</span>
    </span>
  );
}

export function StatusLamp({ status }: { status: SubscriptionStatus | null | undefined }) {
  if (!status) return <span className="text-faint">—</span>;
  const m = STATUS_META[status];
  return <Lamp color={m.color} label={m.label} />;
}

export function Tag({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn('inline-flex items-center rounded-md border border-line bg-panel-2 px-2 py-0.5 text-xs text-mute', className)}>
      {children}
    </span>
  );
}

export function Code({ children }: { children: ReactNode }) {
  // Codes, licence ids and versions are always left-to-right, isolated from the Arabic text around them
  return (
    <span dir="ltr" className="code-text whitespace-nowrap text-[0.95em] [unicode-bidi:isolate]">
      {children}
    </span>
  );
}
