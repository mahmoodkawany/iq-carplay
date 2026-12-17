// Starts a real PostgreSQL 17 (embedded-postgres), loads the Supabase stub and
// applies every migration in supabase/migrations in order.
// Usable from vitest globalSetup and directly: `node test/db/pg-server.mjs`.

import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../../..');
const migrationsDir = process.env.IQC_MIGRATIONS_DIR ?? path.join(repoRoot, 'supabase', 'migrations');

export async function startTestDatabase({ port = 54329, log = false } = {}) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'iqc-pg-'));
  await fs.chmod(dataDir, 0o777);
  const server = new EmbeddedPostgres({
    databaseDir: path.join(dataDir, 'data'),
    user: 'postgres',
    password: 'postgres',
    port,
    persistent: false,
    createPostgresUser: process.getuid?.() === 0,
    onLog: log ? console.log : () => {},
    onError: (e) => console.error(String(e)),
  });
  await server.initialise();
  await server.start();
  await server.createDatabase('iq_carplay_test');

  const url = `postgresql://postgres:postgres@127.0.0.1:${port}/iq_carplay_test`;
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query(await fs.readFile(path.join(here, 'supabase-stub.sql'), 'utf8'));
    const files = (await fs.readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
    for (const file of files) {
      const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
      try {
        await client.query(sql);
      } catch (err) {
        err.message = `migration ${file} failed: ${err.message}${err.where ? `\n  at ${err.where}` : ''}`;
        throw err;
      }
    }
  } finally {
    await client.end();
  }

  return {
    url,
    async stop() {
      await server.stop();
      await fs.rm(dataDir, { recursive: true, force: true });
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const db = await startTestDatabase({ port: 54330 });
  console.log('migrations applied OK on', db.url);
  const c = new pg.Client({ connectionString: db.url });
  await c.connect();
  const { rows } = await c.query(
    `select count(*)::int as tables from pg_tables where schemaname = 'public'`,
  );
  console.log('public tables:', rows[0].tables);
  await c.end();
  await db.stop();
}
