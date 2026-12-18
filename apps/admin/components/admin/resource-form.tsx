'use client';

import { useState, type FormEvent } from 'react';
import type { FieldDef, Option } from '@/lib/resources';
import { Button, Field, Input, Notice, Select, Textarea, Toggle, cn } from '@/components/ui/primitives';

export type OptionMap = Record<string, Option[]>;

const TZ = 'Asia/Baghdad';

function toLocalInput(iso: unknown): string {
  if (!iso || typeof iso !== 'string') return '';
  const d = new Date(iso);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour') === '24' ? '00' : get('hour')}:${get('minute')}`;
}

/** Converts a DB row value to the form's editable representation. */
export function toFormValue(f: FieldDef, v: unknown): unknown {
  if (v === undefined) v = f.defaultValue;
  switch (f.type) {
    case 'boolean':
      return Boolean(v);
    case 'tags':
    case 'number_tags':
      return Array.isArray(v) ? v.join(', ') : '';
    case 'json':
      return v === undefined || v === null ? '' : JSON.stringify(v, null, 2);
    case 'datetime':
      return toLocalInput(v);
    case 'color':
      return typeof v === 'string' ? v : '#2F7CF6';
    default:
      return v === null || v === undefined ? '' : String(v);
  }
}

export function ResourceForm({
  fields,
  initial,
  optionMap,
  isEdit,
  readOnly,
  submitLabel,
  onSubmit,
}: {
  fields: FieldDef[];
  initial: Record<string, unknown> | null;
  optionMap: OptionMap;
  isEdit: boolean;
  readOnly?: boolean;
  submitLabel: string;
  onSubmit: (values: Record<string, unknown>) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(fields.map((f) => [f.name, toFormValue(f, initial ? initial[f.name] : undefined)])),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const set = (name: string, v: unknown) => setValues((s) => ({ ...s, [name]: v }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const res = await onSubmit(values);
    setPending(false);
    if (!res.ok) setError(res.error ?? 'تعذر الحفظ');
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {fields.map((f) => {
          const id = `f-${f.name}`;
          const disabled = readOnly || (isEdit && f.immutable);
          const v = values[f.name];
          if (f.type === 'boolean') {
            return (
              <div key={f.name} className={cn('flex flex-col justify-end gap-1', f.wide && 'sm:col-span-2')}>
                <Toggle
                  label={f.label}
                  checked={Boolean(v)}
                  disabled={disabled}
                  onChange={(e) => set(f.name, e.currentTarget.checked)}
                />
                {f.help ? <p className="text-xs text-mute">{f.help}</p> : null}
              </div>
            );
          }
          const options = f.options?.length ? f.options : optionMap[f.name] ?? [];
          return (
            <Field
              key={f.name}
              htmlFor={id}
              label={
                <>
                  {f.label}
                  {f.required ? <span className="text-lamp-revoked"> *</span> : null}
                </>
              }
              help={f.help}
              className={cn((f.wide || f.type === 'textarea' || f.type === 'json') && 'sm:col-span-2')}
            >
              {f.type === 'textarea' || f.type === 'json' ? (
                <Textarea
                  id={id}
                  value={String(v ?? '')}
                  disabled={disabled}
                  dir={f.type === 'json' || f.ltr ? 'ltr' : undefined}
                  className={f.type === 'json' ? 'font-mono text-xs' : undefined}
                  onChange={(e) => set(f.name, e.currentTarget.value)}
                />
              ) : f.type === 'select' ? (
                <Select id={id} value={String(v ?? '')} disabled={disabled} onChange={(e) => set(f.name, e.currentTarget.value)}>
                  {f.nullableSelect || !f.required ? <option value="">—</option> : null}
                  {options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              ) : f.type === 'audio' ? (
                <AudioField id={id} value={String(v ?? '')} disabled={disabled} onChange={(url) => set(f.name, url)} />
              ) : f.type === 'color' ? (
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label={f.label}
                    value={String(v || '#2F7CF6')}
                    disabled={disabled}
                    onChange={(e) => set(f.name, e.currentTarget.value.toUpperCase())}
                    className="h-10 w-12 cursor-pointer rounded-[var(--radius-control)] border border-line bg-asphalt p-1"
                  />
                  <Input id={id} dir="ltr" value={String(v ?? '')} disabled={disabled} onChange={(e) => set(f.name, e.currentTarget.value)} />
                </div>
              ) : (
                <Input
                  id={id}
                  type={f.type === 'number' ? 'number' : f.type === 'datetime' ? 'datetime-local' : f.type === 'url' ? 'url' : 'text'}
                  step={f.step}
                  dir={f.ltr || f.type === 'url' || f.type === 'number' ? 'ltr' : undefined}
                  placeholder={f.placeholder}
                  value={String(v ?? '')}
                  disabled={disabled}
                  required={f.required}
                  onChange={(e) => set(f.name, e.currentTarget.value)}
                />
              )}
            </Field>
          );
        })}
      </div>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!readOnly ? (
        <div className="flex justify-end">
          <Button type="submit" variant="primary" disabled={pending}>
            {pending ? 'جارٍ الحفظ…' : submitLabel}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

/** URL field for a recording, with upload to the public media bucket and a player to check it. */
function AudioField({ id, value, disabled, onChange }: { id: string; value: string; disabled?: boolean; onChange: (url: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.append('file', file);
      const res = await fetch('/api/admin/upload', { method: 'POST', body });
      const json = (await res.json().catch(() => ({}))) as { ok?: boolean; url?: string; error?: string };
      if (!res.ok || !json.ok || !json.url) throw new Error(json.error || 'تعذر رفع الملف');
      onChange(json.url);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <Input id={id} type="url" dir="ltr" placeholder="https://…/audio.mp3" value={value} disabled={disabled || busy} onChange={(e) => onChange(e.currentTarget.value)} />
      {!disabled ? (
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-line bg-asphalt px-3 py-2 text-sm">
          <input
            type="file"
            accept="audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/ogg,audio/wav,.mp3,.m4a,.aac,.ogg,.wav"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              if (file) void upload(file);
              e.currentTarget.value = '';
            }}
          />
          {busy ? 'جارٍ الرفع…' : 'رفع ملف صوتي (حتى 4 ميغابايت)'}
        </label>
      ) : null}
      {value && /^https:\/\//i.test(value) ? <audio controls preload="none" src={value} className="w-full" /> : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </div>
  );
}
