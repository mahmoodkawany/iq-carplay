-- =============================================================================
-- IQ CarPlay — 007: activation, sessions, entitlement (called by the API with
-- the service role ONLY — execute is revoked from anon/authenticated in 010).
--
-- Every function runs in ONE transaction: a code is redeemed, the period is
-- started/extended, the licence and device session are created — or nothing
-- changes at all. Row locks (FOR UPDATE) serialise concurrent redemptions.
-- Lock order everywhere: code -> device -> subscriber -> subscription -> licence
-- =============================================================================

create or replace function public.generate_license_public_id()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_id text;
begin
  loop
    v_id := 'IQ-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    exit when not exists (select 1 from public.licenses where public_id = v_id);
  end loop;
  return v_id;
end;
$$;

create or replace function public._record_activation_attempt(
  p_ip_hash     text,
  p_device_hash text,
  p_success     boolean,
  p_reason      text,
  p_code_id     uuid
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.activation_attempts (ip_hash, device_hash, success, reason, code_id)
  values (p_ip_hash, p_device_hash, p_success, p_reason, p_code_id);
$$;

-- -----------------------------------------------------------------------------
-- Sliding-window lockout. Thresholds are configurable in app_settings.
-- Per device is strict; per IP is looser because many Iraqi mobile users share
-- carrier IPs (CGNAT). Attempts rejected as 'rate_limited' are not counted,
-- so a lock always ends on time.
-- -----------------------------------------------------------------------------
create or replace function public.activation_lock_status(p_ip_hash text, p_device_hash text)
returns table (locked boolean, retry_after_seconds integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_now        timestamptz := now();
  v_dev_max    integer := public.setting_int('activation.device_max_failures', 5);
  v_dev_window integer := public.setting_int('activation.device_window_minutes', 15);
  v_day_max    integer := public.setting_int('activation.device_max_failures_per_day', 20);
  v_ip_max     integer := public.setting_int('activation.ip_max_failures', 30);
  v_ip_window  integer := public.setting_int('activation.ip_window_minutes', 15);
  v_until      timestamptz;
  v_t          timestamptz;
begin
  if p_device_hash is not null then
    select a.created_at into v_t
      from public.activation_attempts a
     where a.device_hash = p_device_hash and not a.success and a.reason <> 'rate_limited'
       and a.created_at > v_now - make_interval(mins => v_dev_window)
     order by a.created_at desc
    offset greatest(v_dev_max - 1, 0) limit 1;
    if found then v_until := greatest(v_until, v_t + make_interval(mins => v_dev_window)); end if;

    select a.created_at into v_t
      from public.activation_attempts a
     where a.device_hash = p_device_hash and not a.success and a.reason <> 'rate_limited'
       and a.created_at > v_now - interval '24 hours'
     order by a.created_at desc
    offset greatest(v_day_max - 1, 0) limit 1;
    if found then v_until := greatest(v_until, v_t + interval '24 hours'); end if;
  end if;

  if p_ip_hash is not null then
    select a.created_at into v_t
      from public.activation_attempts a
     where a.ip_hash = p_ip_hash and not a.success and a.reason <> 'rate_limited'
       and a.created_at > v_now - make_interval(mins => v_ip_window)
     order by a.created_at desc
    offset greatest(v_ip_max - 1, 0) limit 1;
    if found then v_until := greatest(v_until, v_t + make_interval(mins => v_ip_window)); end if;
  end if;

  locked := v_until is not null and v_until > v_now;
  retry_after_seconds := case when locked then ceil(extract(epoch from (v_until - v_now)))::integer else 0 end;
  return next;
end;
$$;

-- -----------------------------------------------------------------------------
-- Entitlement snapshot (what the app is allowed to do right now)
-- -----------------------------------------------------------------------------
create or replace function public.license_entitlement(p_license_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'license_uuid',     l.id,
    'license_id',       l.public_id,
    'subscriber_id',    s.id,
    'subscriber_ref',   s.ref_no,
    'subscriber_name',  s.full_name,
    'subscriber_phone', s.phone,
    'status',           st.status,
    'has_access',       st.status in ('trial', 'active'),
    'in_grace',         st.status in ('trial', 'active') and now() >= sub.ends_at,
    'is_trial',         sub.is_trial,
    'starts_at',        sub.starts_at,
    'ends_at',          sub.ends_at,
    'access_ends_at',   sub.ends_at + g.grace,
    'server_time',      now(),
    'max_devices',      sub.max_devices,
    'plan', jsonb_build_object(
      'id', p.id, 'slug', p.slug, 'name_ar', p.name_ar, 'name_ku', p.name_ku,
      'name_en', p.name_en, 'features', to_jsonb(p.features))
  )
  from public.licenses l
  join public.subscriptions sub on sub.id = l.subscription_id
  join public.subscribers s on s.id = l.subscriber_id
  join public.subscription_plans p on p.id = sub.plan_id
  cross join lateral (select public.grace_interval() as grace) g
  cross join lateral (
    select public.effective_subscription_status(
      l.status, sub.status, sub.starts_at, sub.ends_at, sub.is_trial, g.grace, now()) as status
  ) st
  where l.id = p_license_id;
$$;

-- -----------------------------------------------------------------------------
-- Redeem an activation code (first activation, renewal, reinstall, extra device)
--
-- p_code_hashes        HMAC(pepper_vN, normalised code) for every configured
--                      pepper version (supports pepper rotation)
-- p_device_hash        HMAC(server pepper, client device id hash)
-- p_session_license_id licence of the calling session (renewal from inside the app)
-- -----------------------------------------------------------------------------
create or replace function public.redeem_activation_code(
  p_code_hashes        text[],
  p_device_hash        text,
  p_device_info        jsonb,
  p_public_key         text,
  p_refresh_token_hash text,
  p_refresh_expires_at timestamptz,
  p_ip_hash            text default null,
  p_session_license_id uuid default null,
  p_integrity          jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now            timestamptz := now();
  v_lock           record;
  v_code           public.activation_codes%rowtype;
  v_plan           public.subscription_plans%rowtype;
  v_device         public.devices%rowtype;
  v_subscriber     public.subscribers%rowtype;
  v_sub            public.subscriptions%rowtype;
  v_lic            public.licenses%rowtype;
  v_support        public.support_settings%rowtype;
  v_target_id      uuid;
  v_session_sub_id uuid;
  v_duration       integer;
  v_max_devices    integer;
  v_active_count   integer;
  v_has_session    boolean := false;
  v_session_id     uuid;
  v_event          text;
  v_prev_ends      timestamptz;
  v_new_ends       timestamptz;
  v_kind           public.renewal_kind;
  v_trial_used     boolean;
  v_platform       text;
begin
  -- 0. input validation -------------------------------------------------------
  if p_device_hash is null or p_device_hash !~ '^[0-9a-f]{64}$'
     or p_refresh_token_hash is null or p_refresh_token_hash !~ '^[0-9a-f]{64}$'
     or p_refresh_expires_at is null or p_refresh_expires_at <= v_now
     or p_code_hashes is null or cardinality(p_code_hashes) not between 1 and 4
  then
    return jsonb_build_object('ok', false, 'error', 'invalid_request');
  end if;

  -- 1. rate limit / lockout ---------------------------------------------------
  select * into v_lock from public.activation_lock_status(p_ip_hash, p_device_hash);
  if v_lock.locked then
    perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'rate_limited', null);
    return jsonb_build_object('ok', false, 'error', 'rate_limited',
                              'retry_after_seconds', v_lock.retry_after_seconds);
  end if;

  -- 2. find & lock the code ---------------------------------------------------
  select * into v_code
    from public.activation_codes c
   where c.code_hash = any (p_code_hashes)
   for update;

  if not found then
    perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'invalid_code', null);
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;

  if v_code.status = 'revoked' then
    perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'code_revoked', v_code.id);
    return jsonb_build_object('ok', false, 'error', 'code_revoked');
  end if;

  -- 3. register the device (ON CONFLICT also row-locks it) --------------------
  v_platform := case when p_device_info ->> 'platform' = 'android_automotive'
                     then 'android_automotive' else 'android' end;

  insert into public.devices as d (device_hash, platform, manufacturer, model, os_version, app_version)
  values (p_device_hash, v_platform,
          left(p_device_info ->> 'manufacturer', 80), left(p_device_info ->> 'model', 80),
          left(p_device_info ->> 'os_version', 40), left(p_device_info ->> 'app_version', 40))
  on conflict (device_hash) do update
     set last_seen_at = v_now,
         platform     = excluded.platform,
         manufacturer = coalesce(excluded.manufacturer, d.manufacturer),
         model        = coalesce(excluded.model, d.model),
         os_version   = coalesce(excluded.os_version, d.os_version),
         app_version  = coalesce(excluded.app_version, d.app_version)
  returning * into v_device;

  if v_device.is_blocked then
    perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'device_blocked', v_code.id);
    return jsonb_build_object('ok', false, 'error', 'device_blocked');
  end if;

  if v_code.status = 'redeemed' then
    -- =========================================================================
    -- 4a. Code already used: re-login (reinstall) or add another device.
    --     The subscription period is NEVER extended again by the same code.
    -- =========================================================================
    select * into v_lic from public.licenses where id = v_code.redeemed_license_id for update;
    if not found then
      perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'invalid_code', v_code.id);
      return jsonb_build_object('ok', false, 'error', 'invalid_code');
    end if;

    select * into v_sub from public.subscriptions where id = v_lic.subscription_id;

    if v_lic.status = 'revoked' or v_sub.status = 'revoked' then
      perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'license_revoked', v_code.id);
      return jsonb_build_object('ok', false, 'error', 'license_revoked', 'license_id', v_lic.public_id);
    end if;
    if v_lic.status = 'suspended' or v_sub.status = 'suspended' then
      perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'license_suspended', v_code.id);
      return jsonb_build_object('ok', false, 'error', 'license_suspended', 'license_id', v_lic.public_id);
    end if;

    select exists (
      select 1 from public.device_sessions
       where license_id = v_lic.id and device_id = v_device.id and status = 'active'
    ) into v_has_session;

    if v_has_session then
      v_event := 'reinstalled';
    else
      select count(*) into v_active_count
        from public.device_sessions where license_id = v_lic.id and status = 'active';
      if v_active_count >= v_sub.max_devices then
        perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'device_limit_reached', v_code.id);
        return jsonb_build_object('ok', false, 'error', 'device_limit_reached',
                                  'license_id', v_lic.public_id, 'max_devices', v_sub.max_devices);
      end if;
      v_event := 'device_added';
    end if;

  else
    -- =========================================================================
    -- 4b. First use of an unused code
    -- =========================================================================
    if v_code.unused_expires_at is not null and v_code.unused_expires_at <= v_now then
      perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'code_expired', v_code.id);
      return jsonb_build_object('ok', false, 'error', 'code_expired');
    end if;

    select * into v_plan from public.subscription_plans where id = v_code.plan_id;
    select * into v_support from public.support_settings where id;

    v_duration := coalesce(v_code.duration_days,
                           case when v_code.kind = 'trial' then v_support.trial_days end,
                           v_plan.duration_days);
    v_max_devices := coalesce(v_code.max_devices, v_plan.max_devices, 1);

    -- who is this code for?
    v_target_id := v_code.subscriber_id;
    if p_session_license_id is not null then
      select l.subscriber_id into v_session_sub_id from public.licenses l where l.id = p_session_license_id;
      if not found then
        return jsonb_build_object('ok', false, 'error', 'session_revoked');
      end if;
      if v_target_id is null then
        v_target_id := v_session_sub_id;
      elsif v_target_id <> v_session_sub_id then
        perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'code_not_for_this_license', v_code.id);
        return jsonb_build_object('ok', false, 'error', 'code_not_for_this_license');
      end if;
    end if;

    if v_code.kind = 'renewal' and v_target_id is null then
      perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'renewal_requires_license', v_code.id);
      return jsonb_build_object('ok', false, 'error', 'renewal_requires_license');
    end if;

    if v_target_id is not null then
      select * into v_subscriber from public.subscribers where id = v_target_id for update;
      if v_subscriber.archived_at is not null then
        perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'subscriber_archived', v_code.id);
        return jsonb_build_object('ok', false, 'error', 'subscriber_archived');
      end if;
      select * into v_sub from public.subscriptions where subscriber_id = v_subscriber.id for update;
      if found then
        select * into v_lic from public.licenses where subscription_id = v_sub.id for update;
      end if;
    end if;

    if v_lic.status = 'revoked' or v_sub.status = 'revoked' then
      perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'license_revoked', v_code.id);
      return jsonb_build_object('ok', false, 'error', 'license_revoked', 'license_id', v_lic.public_id);
    end if;
    if v_lic.status = 'suspended' or v_sub.status = 'suspended' then
      perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'license_suspended', v_code.id);
      return jsonb_build_object('ok', false, 'error', 'license_suspended', 'license_id', v_lic.public_id);
    end if;

    if v_duration = 0 and v_sub.starts_at is null then
      -- a 0-day (recovery) code can only re-bind an already started subscription
      perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'invalid_code', v_code.id);
      return jsonb_build_object('ok', false, 'error', 'invalid_code');
    end if;

    -- free period eligibility: subscriber AND phone AND device (not the device alone)
    if v_code.kind = 'trial' then
      if not coalesce(v_support.trial_enabled, false) then
        perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'trial_disabled', v_code.id);
        return jsonb_build_object('ok', false, 'error', 'trial_disabled');
      end if;

      v_trial_used :=
        (v_device.trial_claimed_at is not null and public.setting_bool('trial.one_per_device', true))
        or (v_subscriber.id is not null and (
              v_subscriber.trial_used_at is not null
              or v_sub.starts_at is not null
              or (v_subscriber.phone is not null and exists (
                    select 1 from public.subscribers x
                     where x.phone = v_subscriber.phone and x.trial_used_at is not null))));

      if v_trial_used then
        perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'trial_not_eligible', v_code.id);
        return jsonb_build_object('ok', false, 'error', 'trial_not_eligible');
      end if;
    end if;

    -- device limit — checked BEFORE anything is changed
    if v_lic.id is not null then
      select exists (
        select 1 from public.device_sessions
         where license_id = v_lic.id and device_id = v_device.id and status = 'active'
      ) into v_has_session;
      if not v_has_session then
        select count(*) into v_active_count
          from public.device_sessions where license_id = v_lic.id and status = 'active';
        if v_active_count >= v_max_devices then
          perform public._record_activation_attempt(p_ip_hash, p_device_hash, false, 'device_limit_reached', v_code.id);
          return jsonb_build_object('ok', false, 'error', 'device_limit_reached',
                                    'license_id', v_lic.public_id, 'max_devices', v_max_devices);
        end if;
      end if;
    end if;

    -- ---- apply ---------------------------------------------------------------
    if v_subscriber.id is null then
      insert into public.subscribers (source) values ('self_activation') returning * into v_subscriber;
    end if;

    if v_sub.id is null then
      insert into public.subscriptions (subscriber_id, plan_id, max_devices)
      values (v_subscriber.id, v_code.plan_id, v_max_devices)
      returning * into v_sub;
    end if;

    if v_sub.starts_at is null then
      -- first activation: the period starts NOW (server time), not at code creation
      v_kind      := 'initial';
      v_prev_ends := null;
      v_new_ends  := v_now + make_interval(days => v_duration);
      update public.subscriptions
         set starts_at   = v_now,
             ends_at     = v_new_ends,
             status      = (case when v_code.kind = 'trial' then 'trial' else 'active' end)::public.subscription_status,
             is_trial    = (v_code.kind = 'trial'),
             plan_id     = v_code.plan_id,
             max_devices = v_max_devices
       where id = v_sub.id
      returning * into v_sub;
      v_event := 'activated';
    elsif v_duration > 0 then
      -- renewal: extend from the later of now / current end (unused days are kept)
      v_kind      := 'renewal';
      v_prev_ends := v_sub.ends_at;
      v_new_ends  := greatest(v_now, v_sub.ends_at) + make_interval(days => v_duration);
      update public.subscriptions
         set ends_at     = v_new_ends,
             status      = 'active',
             is_trial    = false,
             plan_id     = v_code.plan_id,
             max_devices = v_max_devices
       where id = v_sub.id
      returning * into v_sub;
      v_event := 'renewed';
    else
      -- 0-day recovery code: binds the device, period untouched
      v_kind     := null;
      v_new_ends := v_sub.ends_at;
      v_event    := case when v_has_session then 'reinstalled' else 'device_added' end;
    end if;

    if v_lic.id is null then
      insert into public.licenses (public_id, subscriber_id, subscription_id)
      values (public.generate_license_public_id(), v_subscriber.id, v_sub.id)
      returning * into v_lic;
    end if;

    update public.activation_codes
       set status              = 'redeemed',
           redeemed_at         = v_now,
           redeemed_license_id = v_lic.id,
           redeemed_device_id  = v_device.id,
           subscriber_id       = coalesce(subscriber_id, v_subscriber.id)
     where id = v_code.id;

    if v_kind is not null then
      insert into public.subscription_renewals
        (subscription_id, kind, plan_id, code_id, previous_ends_at, new_ends_at, days_added)
      values (v_sub.id, v_kind, v_code.plan_id, v_code.id, v_prev_ends, v_new_ends, v_duration);
    end if;

    if v_code.kind = 'trial' then
      update public.subscribers set trial_used_at = v_now where id = v_subscriber.id;
      update public.devices
         set trial_claimed_at = v_now, trial_subscriber_id = v_subscriber.id
       where id = v_device.id;
    end if;
  end if;

  -- 5. bind the device: one active session per (licence, device) --------------
  update public.device_sessions
     set status = 'replaced', revoked_at = v_now, revoked_reason = v_event
   where license_id = v_lic.id and device_id = v_device.id and status = 'active';

  -- the app holds a single licence: a device moving to another licence frees
  -- its slot on the old one
  update public.device_sessions
     set status = 'replaced', revoked_at = v_now, revoked_reason = 'rebound_to_other_license'
   where device_id = v_device.id and license_id <> v_lic.id and status = 'active';

  insert into public.device_sessions
    (license_id, device_id, public_key, refresh_token_hash, refresh_expires_at,
     app_version, integrity_verdict, last_ip_hash)
  values
    (v_lic.id, v_device.id, p_public_key, p_refresh_token_hash, p_refresh_expires_at,
     left(p_device_info ->> 'app_version', 40), p_integrity, p_ip_hash)
  returning id into v_session_id;

  insert into public.activation_logs
    (event, code_id, subscriber_id, license_id, device_id, session_id, ip_hash, details)
  values
    (v_event, v_code.id, v_lic.subscriber_id, v_lic.id, v_device.id, v_session_id, p_ip_hash,
     jsonb_build_object('code_kind', v_code.kind, 'ends_at', v_new_ends,
                        'integrity', p_integrity is not null));

  perform public._record_activation_attempt(p_ip_hash, p_device_hash, true, v_event, v_code.id);

  return public.license_entitlement(v_lic.id)
      || jsonb_build_object('ok', true, 'event', v_event, 'session_id', v_session_id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Look up a session by refresh token (so the API can verify the Keystore
-- signature with the stored public key BEFORE rotating anything)
-- -----------------------------------------------------------------------------
create or replace function public.get_session_for_refresh(p_refresh_token_hash text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'session_id',  s.id,
    'status',      s.status,
    'public_key',  s.public_key,
    'device_hash', d.device_hash,
    'is_previous', s.previous_refresh_token_hash = p_refresh_token_hash)
  from public.device_sessions s
  join public.devices d on d.id = s.device_id
  where s.refresh_token_hash = p_refresh_token_hash
     or s.previous_refresh_token_hash = p_refresh_token_hash
  limit 1;
$$;

-- -----------------------------------------------------------------------------
-- Refresh-token rotation with reuse detection.
-- The previous token is accepted once more within 2 minutes (lost response on
-- a bad mobile network); after that, presenting it revokes the session.
-- -----------------------------------------------------------------------------
create or replace function public.refresh_device_session(
  p_refresh_token_hash     text,
  p_new_refresh_token_hash text,
  p_new_refresh_expires_at timestamptz,
  p_device_hash            text,
  p_ip_hash                text default null,
  p_app_version            text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now         timestamptz := now();
  v_s           public.device_sessions%rowtype;
  v_is_previous boolean := false;
  v_device_hash text;
  v_lic_status  public.license_status;
begin
  if p_refresh_token_hash !~ '^[0-9a-f]{64}$' or p_new_refresh_token_hash !~ '^[0-9a-f]{64}$'
     or p_device_hash !~ '^[0-9a-f]{64}$' or p_new_refresh_expires_at <= v_now then
    return jsonb_build_object('ok', false, 'error', 'invalid_request');
  end if;

  select * into v_s from public.device_sessions
   where refresh_token_hash = p_refresh_token_hash for update;

  if not found then
    select * into v_s from public.device_sessions
     where previous_refresh_token_hash = p_refresh_token_hash for update;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'invalid_refresh_token');
    end if;
    v_is_previous := true;
  end if;

  if v_s.status <> 'active' then
    return jsonb_build_object('ok', false, 'error', 'session_revoked');
  end if;

  select device_hash into v_device_hash from public.devices where id = v_s.device_id;
  if v_device_hash <> p_device_hash then
    update public.device_sessions
       set status = 'revoked', revoked_at = v_now, revoked_reason = 'device_mismatch'
     where id = v_s.id;
    insert into public.activation_logs (event, license_id, device_id, session_id, ip_hash)
    values ('device_mismatch', v_s.license_id, v_s.device_id, v_s.id, p_ip_hash);
    return jsonb_build_object('ok', false, 'error', 'session_revoked');
  end if;

  if v_is_previous and v_s.last_seen_at < v_now - interval '2 minutes' then
    update public.device_sessions
       set status = 'revoked', revoked_at = v_now, revoked_reason = 'refresh_token_reuse'
     where id = v_s.id;
    insert into public.activation_logs (event, license_id, device_id, session_id, ip_hash)
    values ('refresh_reuse_detected', v_s.license_id, v_s.device_id, v_s.id, p_ip_hash);
    return jsonb_build_object('ok', false, 'error', 'session_revoked');
  end if;

  if v_s.refresh_expires_at <= v_now then
    return jsonb_build_object('ok', false, 'error', 'refresh_expired');
  end if;

  select status into v_lic_status from public.licenses where id = v_s.license_id;
  if v_lic_status = 'revoked' then
    update public.device_sessions
       set status = 'revoked', revoked_at = v_now, revoked_reason = 'license_revoked'
     where id = v_s.id;
    return jsonb_build_object('ok', false, 'error', 'license_revoked');
  end if;

  update public.device_sessions
     set previous_refresh_token_hash = case when v_is_previous then previous_refresh_token_hash
                                            else refresh_token_hash end,
         refresh_token_hash = p_new_refresh_token_hash,
         refresh_expires_at = p_new_refresh_expires_at,
         last_seen_at       = v_now,
         last_ip_hash       = coalesce(p_ip_hash, last_ip_hash),
         app_version        = coalesce(left(p_app_version, 40), app_version)
   where id = v_s.id;

  return public.license_entitlement(v_s.license_id)
      || jsonb_build_object('ok', true, 'session_id', v_s.id);
end;
$$;

-- -----------------------------------------------------------------------------
-- Entitlement for an access-token session (checked on every paid API call,
-- so revocation is immediate even if the access token has not expired yet)
-- -----------------------------------------------------------------------------
create or replace function public.session_entitlement(p_session_id uuid, p_ip_hash text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s public.device_sessions%rowtype;
begin
  select * into v_s from public.device_sessions where id = p_session_id;
  if not found or v_s.status <> 'active' then
    return jsonb_build_object('ok', false, 'error', 'session_revoked');
  end if;

  if v_s.last_seen_at < now() - interval '5 minutes' then
    update public.device_sessions
       set last_seen_at = now(), last_ip_hash = coalesce(p_ip_hash, last_ip_hash)
     where id = v_s.id;
  end if;

  return public.license_entitlement(v_s.license_id)
      || jsonb_build_object('ok', true, 'session_id', v_s.id);
end;
$$;

create or replace function public.logout_device_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_s public.device_sessions%rowtype;
begin
  update public.device_sessions
     set status = 'revoked', revoked_at = now(), revoked_reason = 'logout'
   where id = p_session_id and status = 'active'
  returning * into v_s;

  if found then
    update public.device_tokens set revoked_at = now()
     where device_session_id = v_s.id and revoked_at is null;
    insert into public.activation_logs (event, license_id, device_id, session_id)
    values ('session_logout', v_s.license_id, v_s.device_id, v_s.id);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.register_device_token(
  p_session_id uuid,
  p_provider   text,
  p_token      text,
  p_locale     text default 'ar'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.device_sessions where id = p_session_id and status = 'active') then
    return jsonb_build_object('ok', false, 'error', 'session_revoked');
  end if;

  insert into public.device_tokens (device_session_id, provider, token, locale)
  values (p_session_id, p_provider, p_token,
          case when p_locale in ('ar', 'ku', 'en') then p_locale else 'ar' end)
  on conflict (token) do update
     set device_session_id = excluded.device_session_id,
         provider          = excluded.provider,
         locale            = excluded.locale,
         last_seen_at      = now(),
         revoked_at        = null;

  return jsonb_build_object('ok', true);
end;
$$;
