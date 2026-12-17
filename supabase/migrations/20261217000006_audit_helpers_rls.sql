-- =============================================================================
-- IQ CarPlay — 006: audit triggers, setting helpers, status logic, views, RLS
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Generic audit trigger. Argument 'admin_only' skips rows changed by the system
-- (the activation flow is already recorded in activation_logs).
-- -----------------------------------------------------------------------------
create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor  uuid := (select auth.uid());
  v_redact text[] := array[
    'code_hash', 'refresh_token_hash', 'previous_refresh_token_hash',
    'ciphertext', 'iv', 'public_key', 'token'];
  v_noise  text[] := array['updated_at', 'last_seen_at'];
  v_before jsonb;
  v_after  jsonb;
begin
  if tg_nargs > 0 and tg_argv[0] = 'admin_only' and v_actor is null then
    return coalesce(new, old);
  end if;

  if tg_op in ('UPDATE', 'DELETE') then v_before := to_jsonb(old) - v_redact; end if;
  if tg_op in ('INSERT', 'UPDATE') then v_after := to_jsonb(new) - v_redact; end if;

  if tg_op = 'UPDATE' and (v_before - v_noise) = (v_after - v_noise) then
    return new;
  end if;

  insert into public.audit_logs (actor_id, actor_type, action, entity_type, entity_id, before, after)
  values (
    v_actor,
    case when v_actor is null then 'system' else 'admin' end,
    lower(tg_op),
    tg_table_name,
    coalesce(v_after ->> 'id', v_before ->> 'id', v_after ->> 'key', v_before ->> 'key'),
    v_before,
    v_after
  );
  return coalesce(new, old);
end;
$$;

do $$
declare
  t text;
begin
  -- tables also written by the activation flow: audit admin changes only
  foreach t in array array['subscribers', 'subscriptions', 'licenses', 'activation_codes', 'devices', 'notifications']
  loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I
         for each row execute function public.audit_row_change(''admin_only'')', t || '_audit', t);
  end loop;

  -- code generation is logged once per batch (admin_insert_activation_codes),
  -- so per-row audit on activation_codes only covers updates (revoke/export)
  drop trigger activation_codes_audit on public.activation_codes;
  create trigger activation_codes_audit after update or delete on public.activation_codes
    for each row execute function public.audit_row_change('admin_only');

  -- admin-managed tables: audit everything
  foreach t in array array[
    'admins', 'roles', 'role_permissions', 'subscription_plans', 'payments',
    'app_sections', 'channel_categories', 'tv_channels', 'youtube_links', 'websites',
    'quran_settings', 'quran_reciters', 'radio_stations', 'map_locations', 'service_contacts',
    'api_integrations', 'api_credentials', 'app_settings', 'support_settings', 'app_versions']
  loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I
         for each row execute function public.audit_row_change()', t || '_audit', t);
  end loop;
end;
$$;

-- Explicit audit entry for actions done by the server on behalf of an admin
-- (e.g. saving encrypted API credentials with the service role).
create or replace function public.log_admin_action(
  p_admin_id    uuid,
  p_action      text,
  p_entity_type text,
  p_entity_id   text,
  p_details     jsonb default '{}'
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_logs (actor_id, actor_type, action, entity_type, entity_id, details)
  values (p_admin_id, case when p_admin_id is null then 'system' else 'admin' end,
          p_action, p_entity_type, p_entity_id, coalesce(p_details, '{}'));
$$;

-- -----------------------------------------------------------------------------
-- Guard: never lose the last active super admin
-- -----------------------------------------------------------------------------
create or replace function public.admins_keep_super_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_super_role smallint := (select id from public.roles where key = 'super_admin');
begin
  if old.role_id = v_super_role and old.is_active
     and (tg_op = 'DELETE' or new.role_id <> v_super_role or not new.is_active)
     and not exists (
       select 1 from public.admins a
       where a.id <> old.id and a.role_id = v_super_role and a.is_active)
  then
    raise exception 'cannot remove the last active super admin' using errcode = '42501';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger admins_keep_super_admin before update or delete on public.admins
  for each row execute function public.admins_keep_super_admin();

-- -----------------------------------------------------------------------------
-- Setting helpers
-- -----------------------------------------------------------------------------
create or replace function public.setting_int(p_key text, p_default integer)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select (s.value #>> '{}')::integer from public.app_settings s where s.key = p_key), p_default);
$$;

create or replace function public.setting_bool(p_key text, p_default boolean)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select (s.value #>> '{}')::boolean from public.app_settings s where s.key = p_key), p_default);
$$;

create or replace function public.grace_interval()
returns interval
language sql
stable
security definer
set search_path = ''
as $$
  select make_interval(days => coalesce((select grace_days from public.support_settings where id), 0));
$$;

-- -----------------------------------------------------------------------------
-- Effective status — computed from SERVER time every time it is needed.
-- The stored subscriptions.status is a convenience copy kept in sync by jobs.
-- -----------------------------------------------------------------------------
create or replace function public.effective_subscription_status(
  p_license_status public.license_status,
  p_sub_status     public.subscription_status,
  p_starts_at      timestamptz,
  p_ends_at        timestamptz,
  p_is_trial       boolean,
  p_grace          interval,
  p_now            timestamptz
)
returns public.subscription_status
language sql
immutable
set search_path = ''
as $$
  select case
    when p_license_status = 'revoked' or p_sub_status = 'revoked' then 'revoked'
    when p_license_status = 'suspended' or p_sub_status = 'suspended' then 'suspended'
    when p_starts_at is null or p_ends_at is null then 'pending_activation'
    when p_now >= p_ends_at + coalesce(p_grace, interval '0') then 'expired'
    when p_is_trial then 'trial'
    else 'active'
  end::public.subscription_status;
$$;

-- -----------------------------------------------------------------------------
-- Admin overview view (security_invoker => RLS of the caller applies)
-- -----------------------------------------------------------------------------
create view public.admin_subscribers_overview
with (security_invoker = true)
as
select
  s.id,
  s.ref_no,
  s.full_name,
  s.phone,
  s.email,
  s.governorate,
  s.source,
  s.archived_at,
  s.created_at,
  sub.id          as subscription_id,
  sub.plan_id,
  p.name_ar       as plan_name_ar,
  sub.is_trial,
  sub.starts_at,
  sub.ends_at,
  sub.max_devices,
  l.id            as license_id,
  l.public_id     as license_public_id,
  l.status        as license_status,
  public.effective_subscription_status(
    l.status, sub.status, sub.starts_at, sub.ends_at, sub.is_trial, public.grace_interval(), now()
  )               as effective_status,
  (select count(*) from public.device_sessions ds
    where ds.license_id = l.id and ds.status = 'active')::integer as active_devices,
  (select max(ds.last_seen_at) from public.device_sessions ds
    where ds.license_id = l.id) as last_seen_at
from public.subscribers s
left join public.subscriptions sub on sub.subscriber_id = s.id
left join public.subscription_plans p on p.id = sub.plan_id
left join public.licenses l on l.subscription_id = sub.id;

-- -----------------------------------------------------------------------------
-- Row Level Security
-- anon: no access to anything. Mobile clients never talk to PostgREST
-- directly; they go through the IQ CarPlay API (service role).
-- authenticated: only active admins, filtered by permission.
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public'
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;

-- helper: create select/insert/update/delete policies for one table
create or replace function public._iqc_policies(
  p_table      text,
  p_read_perm  text,
  p_write_perm text default null,
  p_delete_perm text default null
)
returns void
language plpgsql
set search_path = ''
as $$
begin
  if p_read_perm is not null then
    execute format(
      'create policy %I on public.%I for select to authenticated using ((select public.has_permission(%L)))',
      p_table || '_select', p_table, p_read_perm);
  end if;
  if p_write_perm is not null then
    execute format(
      'create policy %I on public.%I for insert to authenticated with check ((select public.has_permission(%L)))',
      p_table || '_insert', p_table, p_write_perm);
    execute format(
      'create policy %I on public.%I for update to authenticated using ((select public.has_permission(%L))) with check ((select public.has_permission(%L)))',
      p_table || '_update', p_table, p_write_perm, p_write_perm);
    execute format(
      'create policy %I on public.%I for delete to authenticated using ((select public.has_permission(%L)))',
      p_table || '_delete', p_table, coalesce(p_delete_perm, p_write_perm));
  end if;
end;
$$;

-- RBAC tables: every admin can read roles/permissions (for the UI);
-- only roles.manage can change them.
create policy roles_select on public.roles for select to authenticated
  using ((select public.current_admin_id()) is not null);
create policy permissions_select on public.permissions for select to authenticated
  using ((select public.current_admin_id()) is not null);
create policy role_permissions_select on public.role_permissions for select to authenticated
  using ((select public.current_admin_id()) is not null);
select public._iqc_policies('roles', null, 'roles.manage');
select public._iqc_policies('role_permissions', null, 'roles.manage');

create policy admins_select on public.admins for select to authenticated
  using (id = (select auth.uid()) or (select public.has_permission('roles.manage')));
select public._iqc_policies('admins', null, 'roles.manage');

-- Subscribers & plans
select public._iqc_policies('subscribers', 'subscribers.read', 'subscribers.write', 'subscribers.delete');
create policy subscription_plans_select on public.subscription_plans for select to authenticated
  using ((select public.current_admin_id()) is not null);
select public._iqc_policies('subscription_plans', null, 'plans.write');

-- Licensing: read-only for admins; every change goes through admin_* functions
select public._iqc_policies('subscriptions', 'subscriptions.read');
select public._iqc_policies('licenses', 'subscriptions.read');
select public._iqc_policies('subscription_renewals', 'subscriptions.read');
select public._iqc_policies('activation_logs', 'subscriptions.read');
select public._iqc_policies('activation_codes', 'codes.read');
select public._iqc_policies('activation_attempts', 'codes.read');
select public._iqc_policies('devices', 'devices.read');
select public._iqc_policies('device_sessions', 'devices.read');

-- Money
select public._iqc_policies('payments', 'payments.read');
select public._iqc_policies('payment_records', 'payments.read');

-- Content
select public._iqc_policies('app_sections', 'content.read', 'content.write');
select public._iqc_policies('channel_categories', 'content.read', 'content.write');
select public._iqc_policies('tv_channels', 'content.read', 'content.write');
select public._iqc_policies('youtube_links', 'content.read', 'content.write');
select public._iqc_policies('websites', 'content.read', 'content.write');
select public._iqc_policies('quran_settings', 'content.read', 'content.write');
select public._iqc_policies('quran_reciters', 'content.read', 'content.write');
select public._iqc_policies('radio_stations', 'content.read', 'content.write');
select public._iqc_policies('map_locations', 'content.read', 'content.write');
select public._iqc_policies('service_contacts', 'content.read', 'content.write');
select public._iqc_policies('favorites', 'subscribers.read');

-- Notifications: admins create drafts/scheduled; the sender worker (service role) sends
select public._iqc_policies('notifications', 'notifications.read');
create policy notifications_insert on public.notifications for insert to authenticated
  with check ((select public.has_permission('notifications.send')) and status in ('draft', 'scheduled'));
create policy notifications_update on public.notifications for update to authenticated
  using ((select public.has_permission('notifications.send')) and status in ('draft', 'scheduled'))
  with check ((select public.has_permission('notifications.send')) and status in ('draft', 'scheduled', 'cancelled'));
create policy notifications_delete on public.notifications for delete to authenticated
  using ((select public.has_permission('notifications.send')) and status in ('draft', 'cancelled'));
select public._iqc_policies('device_tokens', 'notifications.read');

-- API integrations: credentials are written only by the server (encryption key lives there)
select public._iqc_policies('api_integrations', 'api.read', 'api.write');
select public._iqc_policies('api_credentials', 'api.read');
select public._iqc_policies('api_logs', 'api.read');

-- Settings, versions, audit
select public._iqc_policies('app_settings', 'settings.read', 'settings.write');
create policy support_settings_select on public.support_settings for select to authenticated
  using ((select public.has_permission('settings.read')));
create policy support_settings_update on public.support_settings for update to authenticated
  using ((select public.has_permission('settings.write')))
  with check ((select public.has_permission('settings.write')));
select public._iqc_policies('app_versions', 'settings.read', 'app_versions.write');
select public._iqc_policies('audit_logs', 'audit.read');

drop function public._iqc_policies(text, text, text, text);
