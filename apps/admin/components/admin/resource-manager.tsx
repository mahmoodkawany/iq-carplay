'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil, Plus, Search, Trash } from 'lucide-react';
import { toast } from 'sonner';
import { RESOURCES, type ColumnDef, type FieldDef } from '@/lib/resources';
import { saveResource, deleteResource } from '@/lib/actions/resources';
import { fmtDate, fmtDateTime, fmtIQD, fmtNumber } from '@/lib/format';
import { Dialog } from '@/components/ui/dialog';
import { Button, Code, Empty, Input, Lamp, TD, TH, TR, Table } from '@/components/ui/primitives';
import { ResourceForm, type OptionMap } from './resource-form';

type Row = Record<string, unknown>;

function cell(col: ColumnDef, row: Row, field: FieldDef | undefined, optionMap: OptionMap) {
  const v = row[col.field];
  switch (col.kind) {
    case 'enabled':
      return v ? <Lamp color="text-lamp-active" label="مفعّل" /> : <Lamp color="text-lamp-pending" label="معطّل" />;
    case 'bool':
      return v ? 'نعم' : <span className="text-faint">لا</span>;
    case 'money':
      return fmtIQD(v as number);
    case 'number':
      return v === null || v === undefined ? <span className="text-faint">—</span> : fmtNumber(v as number);
    case 'date':
      return fmtDate(v as string);
    case 'datetime':
      return fmtDateTime(v as string);
    case 'code':
      return v === null || v === undefined ? (
        <span className="text-faint">—</span>
      ) : (
        <span className="block max-w-[34ch] truncate">
          <Code>{typeof v === 'object' ? JSON.stringify(v) : String(v)}</Code>
        </span>
      );
    case 'color':
      return v ? (
        <span className="inline-flex items-center gap-2">
          <span className="size-4 rounded border border-line" style={{ background: String(v) }} />
          <Code>{String(v)}</Code>
        </span>
      ) : null;
    case 'option': {
      const opts = field?.options?.length ? field.options : optionMap[col.field] ?? [];
      return opts.find((o) => o.value === v)?.label ?? (v ? String(v) : <span className="text-faint">—</span>);
    }
    case 'tags':
      return Array.isArray(v) ? v.join('، ') : '—';
    default:
      return v === null || v === undefined || v === '' ? <span className="text-faint">—</span> : String(v);
  }
}

export function ResourceManager({
  resourceKey,
  rows,
  canWrite,
  optionMap,
}: {
  resourceKey: string;
  rows: Row[];
  canWrite: boolean;
  optionMap: OptionMap;
}) {
  const def = RESOURCES[resourceKey]!;
  const pk = def.pk ?? 'id';
  const router = useRouter();
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<Row | null | 'new'>(null);
  const [deleting, setDeleting] = useState<Row | null>(null);
  const fieldByName = useMemo(() => Object.fromEntries(def.fields.map((f) => [f.name, f])), [def]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term || !def.search) return rows;
    return rows.filter((r) => def.search!.some((c) => String(r[c] ?? '').toLowerCase().includes(term)));
  }, [rows, q, def.search]);

  async function onSave(values: Record<string, unknown>) {
    const id = editing && editing !== 'new' ? String(editing[pk]) : null;
    const res = await saveResource(resourceKey, id, values);
    if (res.ok) {
      toast.success(res.message ?? 'تم الحفظ');
      setEditing(null);
      router.refresh();
    }
    return res;
  }

  async function onDelete() {
    if (!deleting) return;
    const res = await deleteResource(resourceKey, String(deleting[pk]));
    if (res.ok) {
      toast.success(res.message ?? 'تم الحذف');
      router.refresh();
    } else toast.error(res.error);
    setDeleting(null);
  }

  const canDelete = canWrite && def.canDelete !== false;

  return (
    <div className="rounded-[var(--radius-panel)] border border-line bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        {def.search ? (
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <Input value={q} onChange={(e) => setQ(e.currentTarget.value)} placeholder="بحث…" className="ps-9" aria-label="بحث" />
          </div>
        ) : (
          <p className="text-sm text-mute">{fmtNumber(rows.length)} عنصر</p>
        )}
        {canWrite && def.canCreate !== false ? (
          <Button variant="primary" size="sm" onClick={() => setEditing('new')}>
            <Plus /> إضافة {def.singular}
          </Button>
        ) : null}
      </div>

      {filtered.length === 0 ? (
        <Empty title={q ? 'لا نتائج مطابقة' : `لا يوجد ${def.singular} بعد`}>
          {canWrite && !q ? `أضف أول ${def.singular} من زر الإضافة.` : null}
        </Empty>
      ) : (
        <Table>
          <thead>
            <tr>
              {def.columns.map((c) => (
                <TH key={c.field}>{c.label}</TH>
              ))}
              <TH className="w-24" />
            </tr>
          </thead>
          <tbody>
            {filtered.map((row) => (
              <TR key={String(row[pk])}>
                {def.columns.map((c, i) => (
                  <TD key={c.field} className={i === 0 ? 'font-medium' : undefined}>
                    {cell(c, row, fieldByName[c.field], optionMap)}
                  </TD>
                ))}
                <TD>
                  <div className="flex justify-end gap-1">
                    <Button variant="ghost" size="sm" onClick={() => setEditing(row)} aria-label={canWrite ? 'تعديل' : 'عرض'}>
                      <Pencil />
                    </Button>
                    {canDelete && !(def.protectedFlag && row[def.protectedFlag]) ? (
                      <Button variant="ghost" size="sm" onClick={() => setDeleting(row)} aria-label="حذف">
                        <Trash />
                      </Button>
                    ) : null}
                  </div>
                </TD>
              </TR>
            ))}
          </tbody>
        </Table>
      )}

      <Dialog
        open={editing !== null}
        onOpenChange={(o) => !o && setEditing(null)}
        title={editing === 'new' ? `إضافة ${def.singular}` : canWrite ? `تعديل ${def.singular}` : def.singular}
        wide
      >
        {editing !== null ? (
          <ResourceForm
            key={editing === 'new' ? 'new' : String(editing[pk])}
            fields={def.fields}
            initial={editing === 'new' ? null : editing}
            optionMap={optionMap}
            isEdit={editing !== 'new'}
            readOnly={!canWrite}
            submitLabel={editing === 'new' ? 'إضافة' : 'حفظ التعديلات'}
            onSubmit={onSave}
          />
        ) : null}
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(o) => !o && setDeleting(null)} title={`حذف ${def.singular}`}>
        <p className="text-sm text-mute">سيُحذف هذا العنصر نهائياً من التطبيق. لا يمكن التراجع عن الحذف.</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button onClick={() => setDeleting(null)}>إلغاء</Button>
          <Button variant="danger" onClick={onDelete}>
            حذف نهائياً
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

export function SingletonEditor({
  resourceKey,
  row,
  canWrite,
  optionMap,
}: {
  resourceKey: string;
  row: Row | null;
  canWrite: boolean;
  optionMap: OptionMap;
}) {
  const def = RESOURCES[resourceKey]!;
  const router = useRouter();
  return (
    <div className="rounded-[var(--radius-panel)] border border-line bg-panel p-5">
      <ResourceForm
        fields={def.fields}
        initial={row}
        optionMap={optionMap}
        isEdit
        readOnly={!canWrite}
        submitLabel="حفظ الإعدادات"
        onSubmit={async (values) => {
          const res = await saveResource(resourceKey, null, values);
          if (res.ok) {
            toast.success(res.message ?? 'تم الحفظ');
            router.refresh();
          }
          return res;
        }}
      />
    </div>
  );
}
