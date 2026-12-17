-- =============================================================================
-- IQ CarPlay — 004: remotely managed content
-- Content changes reach the app without a new APK. New NATIVE capabilities
-- (a section type the app does not know) still require a new app build.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Home sections (Dynamic Sections Builder)
-- -----------------------------------------------------------------------------
create table public.app_sections (
  id                 uuid primary key default gen_random_uuid(),
  key                text not null unique check (key ~ '^[a-z0-9_-]{2,40}$'),
  type               text not null check (type in (
                       -- built-in modules
                       'youtube', 'live_tv', 'quran', 'maps', 'websites', 'contacts', 'radio',
                       'notifications', 'favorites', 'my_subscription', 'settings',
                       -- generic dynamic types
                       'webview', 'video', 'hls', 'audio', 'external_link', 'api_list')),
  title_ar           text not null,
  title_ku           text,
  title_en           text,
  icon               text not null default 'circle',
  color              text check (color is null or color ~ '^#[0-9A-Fa-f]{6}$'),
  image_url          text check (image_url is null or image_url ~* '^https://'),
  sort_order         integer not null default 0,
  is_enabled         boolean not null default true,
  is_premium         boolean not null default true,
  is_system          boolean not null default false,
  api_integration_id uuid,           -- FK added in 005 (api_integrations)
  config             jsonb not null default '{}',
  min_app_version    integer not null default 1,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index app_sections_order_idx on public.app_sections (sort_order) where is_enabled;
create trigger app_sections_updated_at before update on public.app_sections
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Live TV
-- -----------------------------------------------------------------------------
create table public.channel_categories (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9_-]{2,40}$'),
  name_ar    text not null,
  name_ku    text,
  name_en    text,
  sort_order integer not null default 0,
  is_enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.tv_channels (
  id          uuid primary key default gen_random_uuid(),
  name_ar     text not null,
  name_ku     text,
  name_en     text,
  logo_url    text check (logo_url is null or logo_url ~* '^https://'),
  category_id uuid references public.channel_categories (id) on delete set null,
  country     text,
  stream_type text not null default 'hls' check (stream_type in ('hls', 'dash', 'mp4')),
  stream_url  text not null check (stream_url ~* '^https?://'),
  backup_url  text check (backup_url is null or backup_url ~* '^https?://'),
  audio_url   text check (audio_url is null or audio_url ~* '^https?://'),
  is_enabled  boolean not null default true,
  is_premium  boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index tv_channels_order_idx on public.tv_channels (sort_order) where is_enabled;
create index tv_channels_category_idx on public.tv_channels (category_id);
create trigger tv_channels_updated_at before update on public.tv_channels
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- YouTube — links only. The app opens the official app / official embed.
-- No stream extraction, no bypassing YouTube restrictions.
-- -----------------------------------------------------------------------------
create table public.youtube_links (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('video', 'channel', 'playlist')),
  youtube_id    text not null check (youtube_id ~ '^[A-Za-z0-9_@.-]{2,64}$'),
  url           text not null check (url ~* '^https://(www\.|m\.)?(youtube\.com|youtu\.be)/'),
  title         text not null,
  description   text,
  thumbnail_url text check (thumbnail_url is null or thumbnail_url ~* '^https://'),
  category      text,
  is_enabled    boolean not null default true,
  is_premium    boolean not null default true,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (kind, youtube_id)
);

create trigger youtube_links_updated_at before update on public.youtube_links
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Websites (WebView) — HTTPS only
-- -----------------------------------------------------------------------------
create table public.websites (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  description   text,
  url           text not null check (url ~* '^https://'),
  logo_url      text check (logo_url is null or logo_url ~* '^https://'),
  open_mode     text not null default 'in_app' check (open_mode in ('in_app', 'external')),
  allowed_hosts text[] not null default '{}',
  is_enabled    boolean not null default true,
  is_premium    boolean not null default true,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create trigger websites_updated_at before update on public.websites
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Quran — text and audio come from Quran Foundation API via the backend.
-- Admins configure reciters/featured surahs; they can never edit Quran text.
-- -----------------------------------------------------------------------------
create table public.quran_settings (
  id                    boolean primary key default true check (id),
  is_enabled            boolean not null default true,
  default_reciter_id    uuid,          -- FK added below
  featured_surahs       smallint[] not null default '{1,18,36,55,67}',
  cache_ttl_seconds     integer not null default 86400 check (cache_ttl_seconds between 0 and 2592000),
  allow_offline_cache   boolean not null default false,
  api_integration_id    uuid,          -- FK added in 005
  updated_at            timestamptz not null default now(),
  constraint quran_featured_valid check (1 <= all (featured_surahs) and 114 >= all (featured_surahs))
);

create table public.quran_reciters (
  id          uuid primary key default gen_random_uuid(),
  external_id integer unique,          -- Quran Foundation recitation id (mapped via API test)
  name_ar     text not null,
  name_en     text not null,
  style       text,
  is_enabled  boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);

alter table public.quran_settings
  add constraint quran_settings_default_reciter_fk
  foreign key (default_reciter_id) references public.quran_reciters (id) on delete set null;

create trigger quran_settings_updated_at before update on public.quran_settings
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Radio
-- -----------------------------------------------------------------------------
create table public.radio_stations (
  id         uuid primary key default gen_random_uuid(),
  name_ar    text not null,
  name_ku    text,
  name_en    text,
  logo_url   text check (logo_url is null or logo_url ~* '^https://'),
  category   text,
  country    text,
  stream_url text not null check (stream_url ~* '^https?://'),
  backup_url text check (backup_url is null or backup_url ~* '^https?://'),
  is_enabled boolean not null default true,
  is_premium boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger radio_stations_updated_at before update on public.radio_stations
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Maps — curated destinations (opened in Google Maps via Android intents)
-- -----------------------------------------------------------------------------
create table public.map_locations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  category    text not null check (category in (
                'fuel', 'restaurant', 'hospital', 'maintenance', 'hotel', 'parking', 'other')),
  latitude    double precision not null check (latitude between -90 and 90),
  longitude   double precision not null check (longitude between -180 and 180),
  address     text,
  phone       text check (phone is null or phone ~ '^\+?[0-9]{3,15}$'),
  governorate text,
  is_enabled  boolean not null default true,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index map_locations_category_idx on public.map_locations (category) where is_enabled;
create trigger map_locations_updated_at before update on public.map_locations
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Service & emergency numbers (always free — never gated by subscription)
-- -----------------------------------------------------------------------------
create table public.service_contacts (
  id           uuid primary key default gen_random_uuid(),
  name_ar      text not null,
  name_ku      text,
  name_en      text,
  phone        text not null check (phone ~ '^\+?[0-9]{3,15}$'),
  category     text not null default 'service' check (category in (
                 'emergency', 'police', 'ambulance', 'fire', 'roadside', 'support', 'service')),
  is_emergency boolean not null default false,
  governorate  text,
  is_enabled   boolean not null default true,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create trigger service_contacts_updated_at before update on public.service_contacts
  for each row execute function public.set_updated_at();

-- -----------------------------------------------------------------------------
-- Favourites (synced per subscriber; personal phone contacts are NEVER uploaded)
-- -----------------------------------------------------------------------------
create table public.favorites (
  id            uuid primary key default gen_random_uuid(),
  subscriber_id uuid not null references public.subscribers (id) on delete cascade,
  item_type     text not null check (item_type in (
                  'tv_channel', 'radio_station', 'website', 'youtube_link',
                  'map_location', 'quran_surah', 'service_contact')),
  item_ref      text not null check (length(item_ref) between 1 and 64),
  created_at    timestamptz not null default now(),
  unique (subscriber_id, item_type, item_ref)
);
