import { getServerApi } from '@iq-carplay/api/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Health check. `configured: false` means server environment variables
 * (Supabase keys or IQC_* secrets) are missing or invalid. Names of missing
 * variables are logged server-side only, never returned.
 */
export async function GET() {
  const time = new Date().toISOString();
  try {
    await getServerApi();
    return Response.json({ ok: true, configured: true, time }, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    console.error('[iqc-api] not configured:', (err as Error).message);
    return Response.json(
      { ok: false, configured: false, time },
      { status: 503, headers: { 'cache-control': 'no-store' } },
    );
  }
}
