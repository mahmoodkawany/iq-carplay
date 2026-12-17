-- =============================================================================
-- IQ CarPlay — 005: notifications, API integrations, settings, versions, audit
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Notifications
-- -----------------------------------------------------------------------------
create table public.notifications (
  id                   uuid primary key default gen_random_uuid(),
  title                text not null check (length(title) between 1 and 120),
  body                 text not null check (length(body) between 1 and 1000),
  image_url            text check (image_url is null or image_url ~* '^https://'),
  link_url             text check (link_url is null or link_url ~* '^(https://|iqcarplay://)'),
  category             text not null default 'general' check (category in (
                         'general', 'subscription', 'expiry', 'renewal', 'content')),
  audience             public.notification_audience not null default 'all',
  target_subscriber_id uuid references public.subscribers (id) on delete cascade,
  target_statuses      public.subscription_status[],
  status               public.notification_status not null default 'draft',
  scheduled_at         timestamptz,
  sent_at              timestamptz,
  dedupe_key           text unique,
  stats                jsonb not null default '{}',
  last_error           text,
  created_by           uuid references public.admins (id) on delete set null,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint notifications_target check (
    (audience = 'subscriber' and target_subscriber_id is not null)
    or (audience = 'status_segment' and target_statuses is not null)
    or (audience = 'all'))
);

create index notifications_due_idx on public.notifications (scheduled_at) where status = 'scheduled';
create index notifications_subscriber_idx on public.notifications (target_subscriber_id, created_at desc);
create index notifications_created_idx on public.notifications (created_at desc);

create trigger notifications_updated_at before update on public.notifications
  for each row execute function public.set_updated_at();

-- Push tokens, attached to a device session (so revoking a session stops pushes)
create table public.device_tokens (
  id                uuid primary key default gen_random_uuid(),
  device_session_id uuid not null references public.device_sessions (id) on delete cascade,
  provider          text not null check (provider in ('expo', 'fcm')),
  token             text not null unique check (length(token) between 10 and 512),
  locale            text not null default 'ar' check (locale in ('ar', 'ku', 'en')),
  created_at        timestamptz not null default now(),
  last_seen_at      timestamptz not null default now(),
  revoked_at        timestamptz
);

create index device_tokens_session_idx on public.device_tokens (device_session_id) where revoked_at is null;

-- -----------------------------------------------------------------------------
-- External API integrations. Secrets live in api_credentials, encrypted with
-- AES-256-GCM using a master key held ONLY in server env (IQC_MASTER_KEY).
-- -----------------------------------------------------------------------------
create table public.api_integrations (
  id                    uuid primary key default gen_random_uuid(),
  key                   text not null unique check (key ~ '^[a-z0-9_-]{2,40}$'),
  name                  text not null,
  base_url              text not null check (base_url ~* '^https://'),
  auth_type             public.api_auth_type not null default 'none',
  token_url             text check (token_url is null or token_url ~* '^https://'),
  scopes                text,
  allowed_headers       text[] not null default '{}',
  timeout_ms            integer not null default 10000 check (timeout_ms between 500 and 60000),
  rate_limit_per_minute integer not null default 60 check (rate_limit_per_minute between 1 and 100000),
  environment           public.api_environment not null default 'production',
  is_enabled            boolean not null default false,
  is_system             boolean not null default false,
  last_status           text check (last_status in ('ok', 'error', 'unknown')) default 'unknown',
  last_checked_at       timestamptz,
  last_success_at       timestamptz,
  last_error            text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

create trigger api_integrations_updated_at before update on public.api_integrations
  for each row execute function public.set_updated_at();

alter table public.app_sections
  add constraint app_sections_api_integration_fk
  foreign key (api_integration_id) references public.api_integrations (id) on delete set null;

alter table public.quran_settings
  add constraint quran_settings_api_integration_fk
  foreign key (api_integration_id) references public.api_integrations (id) on delete set null;

create table public.api_credentials (
  id             uuid primary key default gen_random_uuid(),
  integration_id uuid not null references public.api_integrations (id) on delete cascade,
  kind           text not null check (kind in (
                   'api_key', 'client_id', 'client_secret', 'bearer_token', 'basic_user', 'basic_password')),
  ciphertext     text not null,
  iv             text not null,
  key_version    smallint not null default 1,
  hint           text check (hint is null or length(hint) <= 8),
  is_active      boolean not null default true,
  created_by     uuid references public.admins (id) on delete set null,
  created_at     timestamptz not null default now(),
  rotated_at     timestamptz
);

create unique index api_credentials_active_uniq
  on public.api_credentials (integration_id, kind) where is_active;

create table public.api_logs (
  id             bigint generated always as identity primary key,
  integration_id uuid references public.api_integrations (id) on delete cascade,
  method         text not null,
  path           text not null,          -- never includes query strings with secrets
  status_code    integer,
  duration_ms    integer,
  ok             boolean not null,
  error          text,
  is_test        boolean not null default false,
  created_at     timestamptz not null default now()
);

create index api_logs_integration_idx on public.api_logs (integration_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Settings
-- -----------------------------------------------------------------------------
create table public.app_settings (
  key         text primary key check (key ~ '^[a-z0-9_]+(\.[a-z0-9_]+)*$'),
  value       jsonb not null,
  is_public   boolean not null default false,   -- public = sent to the app
  description text,
  updated_by  uuid references public.admins (id) on delete set null,
  updated_at  timestamptz not null default now()
);

create trigger app_settings_updated_at before update on public.app_settings
  for each row execute function public.set_updated_at();

-- Support & subscription settings (single row)
create table public.support_settings (
  id                    boolean primary key default true check (id),
  support_phone         text check (support_phone is null or support_phone ~ '^\+?[0-9]{7,15}$'),
  whatsapp_number       text check (whatsapp_number is null or whatsapp_number ~ '^[0-9]{7,15}$'),
  whatsapp_message      text not null,
  support_email         text,
  working_hours         text,
  website_url           text check (website_url is null or website_url ~* '^https://'),
  privacy_policy_url    text check (privacy_policy_url is null or privacy_policy_url ~* '^https://'),
  expired_title         text not null,
  expired_body          text not null,
  activation_help_text  text not null,
  show_call_button      boolean not null default true,
  show_renew_button     boolean not null default true,
  renewal_price_iqd     bigint check (renewal_price_iqd is null or renewal_price_iqd >= 0),
  trial_enabled         boolean not null default true,
  trial_days            integer not null default 30 check (trial_days between 1 and 365),
  grace_days            integer not null default 0 check (grace_days between 0 and 30),
  license_check_hours   integer not null default 6 check (license_check_hours between 1 and 168),
  offline_license_hours integer not null default 72 check (offline_license_hours between 1 and 720),
  updated_by            uuid references public.admins (id) on delete set null,
  updated_at            timestamptz not null default now()
);

create trigger support_settings_updated_at before update on public.support_settings
  for each row execute function public.set_updated_at();

create table public.app_versions (
  id                 uuid primary key default gen_random_uuid(),
  platform           text not null default 'android' check (platform in ('android', 'android_automotive')),
  version_name       text not null,
  version_code       integer not null check (version_code > 0),
  min_supported_code integer not null default 1 check (min_supported_code > 0),
  is_mandatory       boolean not null default false,
  download_url       text check (download_url is null or download_url ~* '^https://'),
  release_notes      text,
  is_active          boolean not null default true,
  released_at        timestamptz not null default now(),
  created_at         timestamptz not null default now(),
  unique (platform, version_code)
);

-- -----------------------------------------------------------------------------
-- Audit log — append only. Sensitive columns are redacted before writing.
-- -----------------------------------------------------------------------------
create table public.audit_logs (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  actor_id    uuid,
  actor_type  text not null default 'admin' check (actor_type in ('admin', 'system')),
  action      text not null,
  entity_type text not null,
  entity_id   text,
  before      jsonb,
  after       jsonb,
  details     jsonb not null default '{}'
);

create index audit_logs_created_idx on public.audit_logs (created_at desc);
create index audit_logs_entity_idx on public.audit_logs (entity_type, entity_id, created_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);

create or replace function public.audit_logs_immutable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_logs is append-only' using errcode = '42501';
end;
$$;

create trigger audit_logs_no_update before update or delete on public.audit_logs
  for each row execute function public.audit_logs_immutable();
