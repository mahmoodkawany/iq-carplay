import { can, getAdmin } from '@/lib/auth';
import { createSupabaseService } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Vercel functions accept request bodies up to 4.5 MB
const MAX_BYTES = 4 * 1024 * 1024;
const TYPES: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
};
const BY_EXT: Record<string, string> = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', wav: 'audio/wav' };

const fail = (error: string, status: number) => Response.json({ ok: false, error }, { status, headers: { 'cache-control': 'no-store' } });

/**
 * POST /api/admin/upload (admin session cookie, settings.write) — stores a recording in the
 * public "media" bucket and returns its URL. Used by the travel-prayer and adhan fields.
 */
export async function POST(req: Request): Promise<Response> {
  const admin = await getAdmin();
  if (admin.state !== 'ok') return fail('يلزم تسجيل الدخول', 401);
  if (!can(admin.ctx, 'settings.write')) return fail('لا تملك صلاحية تعديل الإعدادات', 403);

  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return fail('لم يصل أي ملف', 400);
  if (file.size === 0 || file.size > MAX_BYTES) return fail('حجم الملف يجب أن يكون أقل من 4 ميغابايت (MP3 بجودة 64–128 kbps يكفي)', 413);
  const ext = TYPES[file.type] ?? file.name.toLowerCase().split('.').pop() ?? '';
  const contentType = TYPES[file.type] ? file.type : BY_EXT[ext];
  if (!contentType) return fail('الصيغ المقبولة: MP3 أو M4A أو AAC أو OGG أو WAV', 415);

  const service = await createSupabaseService();
  if (!service) return fail('إعداد الخادم لم يكتمل بعد', 503);
  const path = `audio/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${BY_EXT[ext] ? ext : TYPES[file.type]}`;
  const { error } = await service.storage.from('media').upload(path, Buffer.from(await file.arrayBuffer()), {
    contentType,
    cacheControl: '31536000',
    upsert: false,
  });
  if (error) return fail('تعذر حفظ الملف. حاول مرة أخرى.', 500);
  const { data } = service.storage.from('media').getPublicUrl(path);
  return Response.json({ ok: true, url: data.publicUrl }, { headers: { 'cache-control': 'no-store' } });
}
