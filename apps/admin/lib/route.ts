import { getServerApi } from '@iq-carplay/api/server';
import type { IQCarPlayApi } from '@iq-carplay/api';

type Handler = (req: Request) => Promise<Response>;

/**
 * Wraps a IQ CarPlay API handler as a Next.js route handler.
 * Configuration errors (missing env) become a 500 without leaking details.
 */
export function route(name: keyof IQCarPlayApi): Handler {
  return async (req: Request) => {
    try {
      const api = await getServerApi();
      return await (api[name] as Handler)(req);
    } catch (err) {
      console.error('[iqc-api] fatal', (err as Error).message);
      return Response.json(
        { ok: false, error: 'server_error', message: 'حدث خطأ في الخادم. حاول لاحقاً.' },
        { status: 500, headers: { 'cache-control': 'no-store' } },
      );
    }
  };
}
