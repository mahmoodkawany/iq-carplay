-- Lockout counts only guesses.
-- Brute-force protection exists to stop people guessing codes. A failure with a
-- real code (free period already used, device limit, expired, suspended, ...)
-- is not a guess: counting it locked out genuine users who simply retried, and
-- showed "too many attempts" instead of the real reason. Every guess-like
-- outcome is recorded as 'invalid_code', so only that reason is counted now.
-- Thresholds and windows are unchanged.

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
     where a.device_hash = p_device_hash and a.reason = 'invalid_code'
       and a.created_at > v_now - make_interval(mins => v_dev_window)
     order by a.created_at desc
    offset greatest(v_dev_max - 1, 0) limit 1;
    if found then v_until := greatest(v_until, v_t + make_interval(mins => v_dev_window)); end if;

    select a.created_at into v_t
      from public.activation_attempts a
     where a.device_hash = p_device_hash and a.reason = 'invalid_code'
       and a.created_at > v_now - interval '24 hours'
     order by a.created_at desc
    offset greatest(v_day_max - 1, 0) limit 1;
    if found then v_until := greatest(v_until, v_t + interval '24 hours'); end if;
  end if;

  if p_ip_hash is not null then
    select a.created_at into v_t
      from public.activation_attempts a
     where a.ip_hash = p_ip_hash and a.reason = 'invalid_code'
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
