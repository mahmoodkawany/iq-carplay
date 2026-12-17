// A deliberately small PostgREST/GoTrue stand-in for end-to-end tests of the
// production wiring (supabase-js -> HTTP -> Postgres roles/RLS/functions).
// It is NOT PostgREST: it supports only what IQ CarPlay's server uses:
//   POST /rest/v1/rpc/<fn>            named-argument function calls
//   GET  /rest/v1/<table>?select=...  with eq./in. filters, single-object Accept
//   GET  /auth/v1/user                 test admin tokens "test-admin:<uuid>"

import http from 'node:http';
import pg from 'pg';

const IDENT = /^[a-z_][a-z0-9_]*$/;

export function startMiniPostgrest({ dbUrl, port, secretKey, publishableKey }) {
  const pool = new pg.Pool({ connectionString: dbUrl, max: 10 });

  function identify(req) {
    const auth = req.headers.authorization?.replace(/^Bearer\s+/i, '');
    const token = auth || req.headers.apikey;
    if (token === secretKey) return { role: 'service_role', claims: null };
    if (token?.startsWith('test-admin:')) {
      const sub = token.slice('test-admin:'.length);
      return { role: 'authenticated', claims: { sub, role: 'authenticated' } };
    }
    if (token === publishableKey) return { role: 'anon', claims: null };
    return null;
  }

  async function run(who, sql, params) {
    const c = await pool.connect();
    try {
      await c.query('begin');
      await c.query(`set local role ${who.role}`);
      if (who.claims) await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(who.claims)]);
      const r = await c.query(sql, params);
      await c.query('commit');
      return r.rows;
    } catch (e) {
      await c.query('rollback');
      throw e;
    } finally {
      c.release();
    }
  }

  const send = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(body === undefined ? '' : JSON.stringify(body));
  };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname === '/auth/v1/user') {
        const t = req.headers.authorization?.replace(/^Bearer\s+/i, '') ?? '';
        if (!t.startsWith('test-admin:')) return send(res, 401, { message: 'invalid JWT' });
        return send(res, 200, { id: t.slice(11), aud: 'authenticated', role: 'authenticated' });
      }

      const who = identify(req);
      if (!who) return send(res, 401, { code: 'PGRST301', message: 'no valid api key' });

      const rpc = /^\/rest\/v1\/rpc\/([a-z_][a-z0-9_]*)$/.exec(url.pathname);
      if (rpc && req.method === 'POST') {
        let raw = '';
        for await (const chunk of req) raw += chunk;
        const args = raw ? JSON.parse(raw) : {};
        const keys = Object.keys(args);
        if (!keys.every((k) => IDENT.test(k))) return send(res, 400, { message: 'bad arg' });
        // like PostgREST: use the function's declared argument types
        const sig = await pool.query(
          `select p.proargnames as names, array(select format_type(t, null) from unnest(p.proargtypes) t) as types
             from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = $1`, [rpc[1]]);
        if (sig.rows.length !== 1) return send(res, 404, { code: 'PGRST202', message: 'function not found' });
        const typeOf = Object.fromEntries((sig.rows[0].names ?? []).map((n, i) => [n, sig.rows[0].types[i]]));
        for (const k of keys) if (!typeOf[k]) return send(res, 404, { code: 'PGRST202', message: `no argument ${k}` });
        const params = keys.map((k) => {
          const v = args[k];
          return /^jsonb?$/.test(typeOf[k]) && v !== null ? JSON.stringify(v) : v;
        });
        const call = `select public.${rpc[1]}(${keys.map((k, i) => `${k} => $${i + 1}::${typeOf[k]}`).join(', ')}) as result`;
        const rows = await run(who, call, params);
        return send(res, 200, rows[0]?.result ?? null);
      }

      const tbl = /^\/rest\/v1\/([a-z_][a-z0-9_]*)$/.exec(url.pathname);
      if (tbl && req.method === 'GET') {
        const cols = (url.searchParams.get('select') ?? '*').split(',').map((s) => s.trim());
        if (!cols.every((c) => c === '*' || IDENT.test(c))) return send(res, 400, { message: 'bad select' });
        const where = [];
        const params = [];
        for (const [k, v] of url.searchParams) {
          if (k === 'select') continue;
          if (!IDENT.test(k)) return send(res, 400, { message: 'bad filter' });
          if (v.startsWith('eq.')) {
            params.push(v.slice(3));
            where.push(`${k} = $${params.length}`);
          } else if (v.startsWith('in.(') && v.endsWith(')')) {
            const items = v.slice(4, -1).split(',').map((s) => s.replace(/^"|"$/g, ''));
            params.push(items);
            where.push(`${k}::text = any($${params.length})`);
          } else return send(res, 400, { message: `unsupported filter ${v}` });
        }
        const sql = `select ${cols.join(', ')} from public.${tbl[1]}${where.length ? ` where ${where.join(' and ')}` : ''}`;
        const rows = await run(who, sql, params);
        if ((req.headers.accept ?? '').includes('vnd.pgrst.object')) {
          if (rows.length !== 1) return send(res, 406, { code: 'PGRST116', message: 'not exactly one row' });
          return send(res, 200, rows[0]);
        }
        return send(res, 200, rows);
      }
      return send(res, 404, { message: 'not supported by mini-postgrest' });
    } catch (e) {
      return send(res, 400, { code: e.code ?? 'XX000', message: e.message, details: null, hint: null });
    }
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () =>
      resolve({
        url: `http://127.0.0.1:${port}`,
        close: async () => {
          await new Promise((r) => server.close(r));
          await pool.end();
        },
      }),
    );
  });
}
