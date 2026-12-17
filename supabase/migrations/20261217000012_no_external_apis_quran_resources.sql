-- =============================================================================
-- IQ CarPlay — 012: only Quran Foundation as an external API
--
-- * No Firebase Cloud Messaging: notifications become an in-app inbox the app
--   pulls (app_notifications). Expiry reminders are also scheduled locally by
--   the app from the licence end date. device_tokens stays (empty, unused) so
--   existing functions that revoke tokens keep compiling.
-- * No Google Maps Platform and no YouTube Data API: maps open in the phone's
--   maps app via a geo: link; YouTube opens in an in-app WebView.
-- * Quran: admins choose which Quran Foundation translations (e.g. Kurdish) and
--   tafsirs the app offers. The text itself is never stored or edited here.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Push tokens are no longer registered
-- -----------------------------------------------------------------------------
drop function if exists public.register_device_token(uuid, text, text, text);
comment on table public.device_tokens is
  'Unused since migration 012 (no push provider). Kept empty so token-revoking functions stay valid.';

-- -----------------------------------------------------------------------------
-- 2. External integrations: Quran Foundation only
-- -----------------------------------------------------------------------------
delete from public.api_integrations where key in ('google_maps', 'youtube_data', 'firebase_fcm');

update public.api_integrations
   set scopes = 'content.quran.read content.audio.read content.translations.read content.tafsirs.read'
 where key = 'quran_foundation';

-- -----------------------------------------------------------------------------
-- 3. Quran translations and tafsirs offered in the app
-- -----------------------------------------------------------------------------
create table public.quran_resources (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('translation', 'tafsir')),
  external_id  integer not null check (external_id > 0),   -- Quran Foundation resource id
  name         text not null check (length(name) between 1 and 200),
  author_name  text,
  language     text not null default 'arabic' check (language ~ '^[a-z_ -]{2,40}$'),
  is_enabled   boolean not null default true,
  is_default   boolean not null default false,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (kind, external_id)
);

-- at most one default translation and one default tafsir
create unique index quran_resources_one_default on public.quran_resources (kind) where is_default;

create trigger quran_resources_updated_at before update on public.quran_resources
  for each row execute function public.set_updated_at();
create trigger quran_resources_audit after insert or update or delete on public.quran_resources
  for each row execute function public.audit_row_change();

alter table public.quran_resources enable row level security;
create policy quran_resources_select on public.quran_resources for select to authenticated
  using ((select public.has_permission('content.read')));
create policy quran_resources_insert on public.quran_resources for insert to authenticated
  with check ((select public.has_permission('content.write')));
create policy quran_resources_update on public.quran_resources for update to authenticated
  using ((select public.has_permission('content.write'))) with check ((select public.has_permission('content.write')));
create policy quran_resources_delete on public.quran_resources for delete to authenticated
  using ((select public.has_permission('content.write')));

revoke all on public.quran_resources from anon, authenticated;
grant select, insert, update, delete on public.quran_resources to authenticated;
grant all on public.quran_resources to service_role;

-- -----------------------------------------------------------------------------
-- 4. In-app notification inbox (replaces push)
--
-- Published = status 'scheduled' or 'sent' with a time that has passed. Returns
-- what this device session's subscriber should see: everyone, their status
-- segment, or addressed to them. Server (service_role) only.
-- -----------------------------------------------------------------------------
create or replace function public.app_notifications(p_session_id uuid, p_limit integer default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_license_id    uuid;
  v_subscriber_id uuid;
  v_status        public.subscription_status;
  v_items         jsonb;
begin
  select ds.license_id into v_license_id
    from public.device_sessions ds
   where ds.id = p_session_id and ds.status = 'active';
  if v_license_id is null then
    return jsonb_build_object('ok', false, 'error', 'session_revoked');
  end if;

  select l.subscriber_id,
         public.effective_subscription_status(l.status, s.status, s.starts_at, s.ends_at, s.is_trial,
                                              public.grace_interval(), now())
    into v_subscriber_id, v_status
    from public.licenses l
    join public.subscriptions s on s.id = l.subscription_id
   where l.id = v_license_id;

  select coalesce(jsonb_agg(x order by x ->> 'published_at' desc), '[]'::jsonb)
    into v_items
    from (
      select jsonb_build_object(
               'id', n.id,
               'title', n.title,
               'body', n.body,
               'image_url', n.image_url,
               'link_url', n.link_url,
               'category', n.category,
               'published_at', coalesce(n.sent_at, n.scheduled_at, n.created_at)) as x
        from public.notifications n
       where n.status in ('scheduled', 'sent')
         and coalesce(n.sent_at, n.scheduled_at, n.created_at) <= now()
         and coalesce(n.sent_at, n.scheduled_at, n.created_at) > now() - interval '60 days'
         and (n.audience = 'all'
              or (n.audience = 'subscriber' and n.target_subscriber_id = v_subscriber_id)
              or (n.audience = 'status_segment' and v_status = any (n.target_statuses)))
       order by coalesce(n.sent_at, n.scheduled_at, n.created_at) desc
       limit least(greatest(coalesce(p_limit, 30), 1), 100)
    ) q;

  return jsonb_build_object('ok', true, 'items', v_items, 'server_time', now());
end;
$$;

revoke all on function public.app_notifications(uuid, integer) from public, anon, authenticated;
grant execute on function public.app_notifications(uuid, integer) to service_role;

-- -----------------------------------------------------------------------------
-- 5. Quran Foundation credentials entered from the admin panel
--
-- The server encrypts each value with AES-256-GCM (IQC_MASTER_KEYS, server env
-- only) before calling these functions, so the database never sees plaintext.
-- 'development' environment = Quran Foundation "prelive".
-- -----------------------------------------------------------------------------
create or replace function public.admin_set_api_credentials(
  p_integration_key text,
  p_environment     public.api_environment,
  p_scopes          text,
  p_items           jsonb   -- [{kind, ciphertext, iv, key_version, hint}], may be empty to change settings only
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_integration public.api_integrations%rowtype;
  v_item jsonb;
begin
  perform public.require_permission('api.secrets');

  select * into v_integration from public.api_integrations where key = p_integration_key for update;
  if not found then
    raise exception 'unknown integration' using errcode = 'P0002';
  end if;
  if p_scopes is not null and p_scopes !~ '^[a-z][a-z._ ]{1,250}$' then
    raise exception 'invalid scopes' using errcode = '22023';
  end if;

  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if (v_item ->> 'kind') not in ('client_id', 'client_secret', 'api_key') then
      raise exception 'invalid credential kind' using errcode = '22023';
    end if;
    update public.api_credentials
       set is_active = false, rotated_at = now()
     where integration_id = v_integration.id and kind = v_item ->> 'kind' and is_active;
    insert into public.api_credentials (integration_id, kind, ciphertext, iv, key_version, hint, created_by)
    values (v_integration.id, v_item ->> 'kind', v_item ->> 'ciphertext', v_item ->> 'iv',
            coalesce((v_item ->> 'key_version')::smallint, 1), left(v_item ->> 'hint', 8),
            public.current_admin_id());
  end loop;

  update public.api_integrations
     set environment = p_environment,
         scopes = coalesce(nullif(btrim(p_scopes), ''), scopes),
         is_enabled = exists (select 1 from public.api_credentials c
                               where c.integration_id = v_integration.id and c.is_active and c.kind = 'client_secret'),
         last_status = 'unknown'
   where id = v_integration.id;

  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.admin_clear_api_credentials(p_integration_key text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_permission('api.secrets');
  update public.api_credentials c
     set is_active = false, rotated_at = now()
    from public.api_integrations i
   where i.key = p_integration_key and c.integration_id = i.id and c.is_active;
  update public.api_integrations set is_enabled = false, last_status = 'unknown' where key = p_integration_key;
  return jsonb_build_object('ok', true);
end;
$$;

-- Encrypted values for the server to decrypt (admins with api.read, for the
-- connection test). Useless without IQC_MASTER_KEYS, which is not in the DB.
create or replace function public.admin_get_api_credentials(p_integration_key text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_result jsonb;
begin
  perform public.require_permission('api.read');
  select jsonb_build_object(
           'integration_id', i.id,
           'environment', i.environment,
           'scopes', i.scopes,
           'enabled', i.is_enabled,
           'credentials', coalesce((
             select jsonb_object_agg(c.kind, jsonb_build_object(
                      'ciphertext', c.ciphertext, 'iv', c.iv, 'key_version', c.key_version,
                      'hint', c.hint, 'saved_at', c.created_at))
               from public.api_credentials c
              where c.integration_id = i.id and c.is_active), '{}'::jsonb))
    into v_result
    from public.api_integrations i
   where i.key = p_integration_key;
  return v_result;
end;
$$;

-- Records the result of a connection test (shown on the API page).
create or replace function public.admin_record_api_check(p_integration_key text, p_ok boolean, p_error text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_permission('api.read');
  update public.api_integrations
     set last_status = case when p_ok then 'ok' else 'error' end,
         last_checked_at = now(),
         last_success_at = case when p_ok then now() else last_success_at end,
         last_error = case when p_ok then null else left(p_error, 300) end
   where key = p_integration_key;
end;
$$;

revoke all on function public.admin_set_api_credentials(text, public.api_environment, text, jsonb) from public, anon;
revoke all on function public.admin_clear_api_credentials(text) from public, anon;
revoke all on function public.admin_get_api_credentials(text) from public, anon;
revoke all on function public.admin_record_api_check(text, boolean, text) from public, anon;
grant execute on function public.admin_set_api_credentials(text, public.api_environment, text, jsonb) to authenticated;
grant execute on function public.admin_clear_api_credentials(text) to authenticated;
grant execute on function public.admin_get_api_credentials(text) to authenticated;
grant execute on function public.admin_record_api_check(text, boolean, text) to authenticated;
