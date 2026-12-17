-- =============================================================================
-- IQ CarPlay — 010: explicit privileges
-- Supabase grants broad default privileges to anon/authenticated on the public
-- schema. We revoke everything and grant back the minimum. RLS still applies
-- on top of every table grant below.
-- =============================================================================

revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- Future objects are not exposed by default either
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke all on functions from public, anon, authenticated;

grant usage on schema public to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- service_role (the IQ CarPlay API server): everything, except bootstrap
-- -----------------------------------------------------------------------------
grant all on all tables    in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
revoke execute on function public.bootstrap_super_admin(uuid, text) from service_role;

-- -----------------------------------------------------------------------------
-- authenticated (admins) — tables (RLS decides which rows / which admins)
-- -----------------------------------------------------------------------------
grant usage, select on all sequences in schema public to authenticated;

grant select, insert, update, delete on
  public.roles, public.role_permissions, public.admins, public.subscribers,
  public.subscription_plans, public.app_sections, public.channel_categories,
  public.tv_channels, public.youtube_links, public.websites, public.quran_settings,
  public.quran_reciters, public.radio_stations, public.map_locations,
  public.service_contacts, public.notifications, public.api_integrations,
  public.app_settings, public.app_versions
to authenticated;

grant select, update on public.support_settings to authenticated;

grant select on
  public.permissions, public.subscriptions, public.licenses, public.subscription_renewals,
  public.activation_logs, public.activation_attempts, public.devices, public.payments,
  public.payment_records, public.favorites, public.api_logs, public.audit_logs,
  public.admin_subscribers_overview
to authenticated;

-- column-level: secrets / hashes are never readable by admins through the API
grant select (
  id, code_hint, key_version, kind, plan_id, duration_days, max_devices, subscriber_id,
  batch_id, status, unused_expires_at, redeemed_at, redeemed_license_id, redeemed_device_id,
  created_by, created_at, revoked_at, revoked_by, revoke_reason, exported_at, note
) on public.activation_codes to authenticated;

grant select (
  id, license_id, device_id, status, refresh_expires_at, app_version, integrity_verdict,
  created_at, last_seen_at, revoked_at, revoked_reason
) on public.device_sessions to authenticated;

grant select (
  id, device_session_id, provider, locale, created_at, last_seen_at, revoked_at
) on public.device_tokens to authenticated;

grant select (
  id, integration_id, kind, key_version, hint, is_active, created_by, created_at, rotated_at
) on public.api_credentials to authenticated;

-- -----------------------------------------------------------------------------
-- authenticated (admins) — functions
-- -----------------------------------------------------------------------------
grant execute on function
  public.current_admin_id(),
  public.is_super_admin(),
  public.has_permission(text),
  public.my_permissions(),
  public.grace_interval(),
  public.effective_subscription_status(public.license_status, public.subscription_status,
    timestamptz, timestamptz, boolean, interval, timestamptz),
  public.admin_touch_login(),
  public.admin_create_subscriber(text, text, text, text, text, uuid, smallint),
  public.admin_archive_subscriber(uuid, boolean),
  public.admin_insert_activation_codes(jsonb, public.code_kind, uuid, integer, smallint, uuid,
    integer, smallint, text),
  public.admin_lookup_code(text[]),
  public.admin_revoke_activation_code(uuid, text),
  public.admin_mark_codes_exported(uuid[]),
  public.admin_change_subscription_period(uuid, integer, public.renewal_kind, uuid, uuid, text),
  public.admin_set_subscription_state(uuid, text, text),
  public.admin_reset_device(uuid, uuid, boolean, text),
  public.admin_set_device_blocked(uuid, boolean, text),
  public.admin_record_payment(uuid, bigint, public.payment_method, numeric, uuid, timestamptz,
    text, text),
  public.admin_set_payment_status(uuid, public.payment_status, text),
  public.dashboard_stats()
to authenticated;
