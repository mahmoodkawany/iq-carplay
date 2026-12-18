-- -----------------------------------------------------------------------------
-- Quran Foundation catalogue sync state (one row).
--
-- The server links/imports every Quran Foundation chapter reciter and every
-- translation and tafsir automatically (packages/api/src/quran/sync.ts), so the
-- app has audio and all languages without manual linking in the admin panel.
-- This row throttles that sync and records its last result. Server only
-- (service_role); admins with content.read may read it.
-- -----------------------------------------------------------------------------
create table public.quran_sync_state (
  id            boolean primary key default true check (id),
  synced_at     timestamptz,
  attempted_at  timestamptz,
  error         text check (error is null or length(error) <= 300),
  summary       jsonb
);

insert into public.quran_sync_state (id) values (true);

alter table public.quran_sync_state enable row level security;
create policy quran_sync_state_select on public.quran_sync_state for select to authenticated
  using ((select public.has_permission('content.read')));

revoke all on public.quran_sync_state from anon, authenticated;
grant select on public.quran_sync_state to authenticated;
grant all on public.quran_sync_state to service_role;
