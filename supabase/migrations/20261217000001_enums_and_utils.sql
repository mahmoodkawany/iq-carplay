-- =============================================================================
-- IQ CarPlay — 001: enums & shared utilities
-- =============================================================================

create type public.subscription_status as enum (
  'pending_activation', 'trial', 'active', 'expired', 'suspended', 'revoked'
);

create type public.license_status as enum ('active', 'suspended', 'revoked');

-- trial = free period, paid = new paid subscription, renewal = extends an existing licence
create type public.code_kind as enum ('trial', 'paid', 'renewal');

create type public.code_status as enum ('unused', 'redeemed', 'revoked');

create type public.session_status as enum ('active', 'replaced', 'revoked');

create type public.renewal_kind as enum (
  'initial', 'renewal', 'extension', 'admin_adjustment'
);

create type public.payment_status as enum ('pending', 'completed', 'refunded', 'void');

create type public.payment_method as enum (
  'cash', 'zaincash', 'fib', 'asia_hawala', 'qi_card', 'bank_transfer', 'other'
);

create type public.notification_status as enum (
  'draft', 'scheduled', 'sending', 'sent', 'failed', 'cancelled'
);

create type public.notification_audience as enum ('all', 'subscriber', 'status_segment');

create type public.api_auth_type as enum (
  'none', 'api_key', 'bearer', 'basic', 'oauth2_client_credentials'
);

create type public.api_environment as enum ('production', 'development');

-- -----------------------------------------------------------------------------
-- updated_at trigger
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
