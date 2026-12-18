import { API_URL, APP_VERSION } from '../config';

export type AppLocale = 'ar' | 'ku' | 'en';

/** Error with the server's stable code. `network` / `timeout` mean the server was not reached. */
export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly extra: { retry_after_seconds?: number; license_id?: string; max_devices?: number } = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
  get offline(): boolean {
    return this.code === 'network' || this.code === 'timeout';
  }
}

let locale: AppLocale = 'ar';
export function setApiLocale(next: AppLocale): void {
  locale = next;
}

/** Server clock offset (server − device), learned from every response that carries server time. */
let serverOffsetMs: number | null = null;
export function noteServerTime(serverIso: string | undefined | null, sentAt: number, receivedAt: number): void {
  if (!serverIso) return;
  const server = Date.parse(serverIso);
  // whole milliseconds: the server once required integer timestamps (signed requests)
  if (Number.isFinite(server)) serverOffsetMs = Math.round(server - (sentAt + receivedAt) / 2);
}
export function serverOffset(): number | null {
  return serverOffsetMs;
}

export interface RequestOptions {
  method?: 'GET' | 'POST';
  body?: unknown;
  token?: string | null;
  timeoutMs?: number;
}

export async function apiRequest<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 15_000);
  const headers: Record<string, string> = {
    accept: 'application/json',
    'x-iqc-locale': locale,
    'x-iqc-app-version': APP_VERSION,
  };
  if (opts.body !== undefined) headers['content-type'] = 'application/json';
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;

  const sentAt = Date.now();
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    });
  } catch (e) {
    const aborted = (e as { name?: string })?.name === 'AbortError';
    throw new ApiError(aborted ? 'timeout' : 'network', aborted ? 'timeout' : 'network', 0);
  } finally {
    clearTimeout(timer);
  }

  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    body = null;
  }
  const receivedAt = Date.now();
  const serverTime =
    (body?.server_time as string | undefined) ??
    ((body?.entitlement as { server_time?: string } | undefined)?.server_time) ??
    (typeof body?.time === 'string' ? (body.time as string) : undefined);
  noteServerTime(serverTime, sentAt, receivedAt);

  if (!res.ok || !body || body.ok === false) {
    const code = typeof body?.error === 'string' ? body.error : res.status >= 500 ? 'server_error' : 'bad_response';
    const message = typeof body?.message === 'string' ? body.message : code;
    throw new ApiError(code, message, res.status, {
      retry_after_seconds: typeof body?.retry_after_seconds === 'number' ? body.retry_after_seconds : undefined,
      license_id: typeof body?.license_id === 'string' ? body.license_id : undefined,
      max_devices: typeof body?.max_devices === 'number' ? body.max_devices : undefined,
    });
  }
  return body as T;
}
