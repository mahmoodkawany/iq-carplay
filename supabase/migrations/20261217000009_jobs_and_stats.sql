-- =============================================================================
-- IQ CarPlay — 009: scheduled jobs (expiry, reminders, cleanup) & dashboard stats
-- =============================================================================

-- Keep the stored status column in sync (access is always computed live anyway)
create or replace function public.expire_due_subscriptions()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
begin
  with expired as (
    update public.subscriptions s
       set status = 'expired'
     where s.status in ('trial', 'active')
       and s.ends_at is not null
       and now() >= s.ends_at + public.grace_interval()
    returning s.id, s.subscriber_id, s.ends_at
  ), logged as (
    insert into public.activation_logs (event, subscriber_id, license_id, details)
    select 'subscription_expired', e.subscriber_id, l.id, jsonb_build_object('ends_at', e.ends_at)
      from expired e
      left join public.licenses l on l.subscription_id = e.id
    returning 1
  )
  select count(*) into v_n from logged;
  return v_n;
end;
$$;

-- Reminders 7 / 3 / 1 days before the end and on expiry.
-- dedupe_key makes the job idempotent (safe to run every few minutes);
-- the key includes ends_at, so a renewal creates a fresh set of reminders.
create or replace function public.enqueue_expiry_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_n integer;
  v_expired_title text;
  v_expired_body  text;
begin
  select expired_title, expired_body into v_expired_title, v_expired_body
    from public.support_settings where id;

  with thresholds (days, next_days) as (
    values (7, 3), (3, 1), (1, 0)
  ), due as (
    select s.subscriber_id, s.id as subscription_id, s.ends_at, t.days
      from public.subscriptions s
      join public.licenses l on l.subscription_id = s.id and l.status = 'active'
      join thresholds t on now() >= s.ends_at - make_interval(days => t.days)
                       and now() <  s.ends_at - make_interval(days => t.next_days)
     where s.status in ('trial', 'active') and s.ends_at is not null
    union all
    select s.subscriber_id, s.id, s.ends_at, 0
      from public.subscriptions s
      join public.licenses l on l.subscription_id = s.id and l.status = 'active'
     where s.ends_at is not null and s.status in ('trial', 'active', 'expired')
       and now() >= s.ends_at and now() < s.ends_at + interval '1 day'
  ), ins as (
    insert into public.notifications
      (title, body, category, audience, target_subscriber_id, status, scheduled_at, dedupe_key, link_url)
    select
      case when d.days = 0 then coalesce(v_expired_title, 'انتهت مدة اشتراكك')
           else 'تذكير بتجديد الاشتراك' end,
      case d.days
        when 7 then 'سينتهي اشتراكك في IQ CarPlay خلال 7 أيام. جدّد اشتراكك للاستمرار في استخدام الخدمات.'
        when 3 then 'سينتهي اشتراكك في IQ CarPlay خلال 3 أيام. تواصل معنا للتجديد.'
        when 1 then 'سينتهي اشتراكك في IQ CarPlay خلال يوم واحد. جدّد الآن لتجنب انقطاع الخدمة.'
        else coalesce(v_expired_body, 'انتهت مدة اشتراكك، يمكنك التواصل معنا لتجديد الاشتراك.')
      end,
      'expiry', 'subscriber', d.subscriber_id, 'scheduled', now(),
      format('expiry:%s:%s:%s', d.subscription_id, d.days, extract(epoch from d.ends_at)::bigint),
      'iqcarplay://subscription'
    from due d
    on conflict (dedupe_key) do nothing
    returning 1
  )
  select count(*) into v_n from ins;
  return v_n;
end;
$$;

create or replace function public.cleanup_old_records()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.activation_attempts where created_at < now() - interval '180 days';
  delete from public.api_logs where created_at < now() - interval '90 days';
  update public.device_tokens set revoked_at = now()
   where revoked_at is null and last_seen_at < now() - interval '120 days';
$$;

-- -----------------------------------------------------------------------------
-- Dashboard statistics — real data only. Money = completed payments.
-- Days are computed in Asia/Baghdad.
-- -----------------------------------------------------------------------------
create or replace function public.dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_grace       interval := public.grace_interval();
  v_now         timestamptz := now();
  v_day_start   timestamptz := (date_trunc('day', v_now at time zone 'Asia/Baghdad')) at time zone 'Asia/Baghdad';
  v_month_start timestamptz := (date_trunc('month', v_now at time zone 'Asia/Baghdad')) at time zone 'Asia/Baghdad';
  v_result      jsonb;
begin
  perform public.require_permission('dashboard.read');

  with st as (
    select public.effective_subscription_status(l.status, s.status, s.starts_at, s.ends_at,
                                                s.is_trial, v_grace, v_now) as status,
           s.ends_at
      from public.subscriptions s
      join public.subscribers sb on sb.id = s.subscriber_id and sb.archived_at is null
      left join public.licenses l on l.subscription_id = s.id
  )
  select jsonb_build_object(
    'generated_at',          v_now,
    'subscribers_total',     (select count(*) from public.subscribers where archived_at is null),
    'active',                (select count(*) from st where status = 'active'),
    'trial',                 (select count(*) from st where status = 'trial'),
    'expired',               (select count(*) from st where status = 'expired'),
    'suspended',             (select count(*) from st where status = 'suspended'),
    'revoked',               (select count(*) from st where status = 'revoked'),
    'pending_activation',    (select count(*) from st where status = 'pending_activation'),
    'expiring_7_days',       (select count(*) from st where status in ('active', 'trial')
                                and ends_at <= v_now + interval '7 days'),
    'codes_available',       (select count(*) from public.activation_codes
                               where status = 'unused' and (unused_expires_at is null or unused_expires_at > v_now)),
    'codes_used',            (select count(*) from public.activation_codes where status = 'redeemed'),
    'devices_active',        (select count(distinct device_id) from public.device_sessions where status = 'active'),
    'revenue_today_iqd',     (select coalesce(sum(amount_iqd), 0) from public.payments
                               where status = 'completed' and paid_at >= v_day_start),
    'revenue_month_iqd',     (select coalesce(sum(amount_iqd), 0) from public.payments
                               where status = 'completed' and paid_at >= v_month_start),
    'renewals_month',        (select count(*) from public.subscription_renewals
                               where kind = 'renewal' and created_at >= v_month_start),
    'channels_total',        (select count(*) from public.tv_channels where is_enabled),
    'websites_total',        (select count(*) from public.websites where is_enabled),
    'radio_total',           (select count(*) from public.radio_stations where is_enabled),
    'api_services',          coalesce((select jsonb_agg(jsonb_build_object(
                                 'key', key, 'name', name, 'enabled', is_enabled,
                                 'status', last_status, 'last_checked_at', last_checked_at) order by name)
                               from public.api_integrations), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$$;

-- -----------------------------------------------------------------------------
-- pg_cron schedules (Supabase has pg_cron; skipped where it is unavailable)
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.schedule('iqc-expire-subscriptions', '*/10 * * * *', 'select public.expire_due_subscriptions()');
      perform cron.schedule('iqc-expiry-reminders', '*/15 * * * *', 'select public.enqueue_expiry_notifications()');
      perform cron.schedule('iqc-cleanup', '30 3 * * *', 'select public.cleanup_old_records()');
    exception when others then
      raise notice 'pg_cron not scheduled: % — enable pg_cron in the dashboard and re-run these schedules', sqlerrm;
    end;
  else
    raise notice 'pg_cron is not available; schedule the job functions externally';
  end if;
end;
$$;
