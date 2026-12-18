-- -----------------------------------------------------------------------------
-- Car extras (app 1.3.0+):
--  - travel prayer (دعاء السفر) played when the phone connects to the car, and the
--    adhan at prayer times: the admin uploads the recordings (support_settings);
--  - spoken news in the car: headlines from the websites' RSS feeds, read by the
--    phone's text-to-speech (websites.rss_url, websites.news_in_car).
-- -----------------------------------------------------------------------------
alter table public.support_settings
  add column if not exists travel_dua_audio_url text check (travel_dua_audio_url is null or travel_dua_audio_url ~* '^https://'),
  add column if not exists adhan_audio_url text check (adhan_audio_url is null or adhan_audio_url ~* '^https://'),
  add column if not exists adhan_fajr_audio_url text check (adhan_fajr_audio_url is null or adhan_fajr_audio_url ~* '^https://');

alter table public.websites
  add column if not exists rss_url text check (rss_url is null or rss_url ~* '^https://'),
  add column if not exists news_in_car boolean not null default false;

-- public bucket for recordings the admin uploads (served by URL; uploads go through the
-- admin panel's server with the service key, so no write policy is needed)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', true, 8388608,
        array['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/x-wav'])
on conflict (id) do nothing;

-- the two Arabic news feeds that publish RSS (Rudaw publishes none)
update public.websites set rss_url = 'https://www.kurdistan24.net/ar/rss.xml', news_in_car = true
 where rss_url is null and url ilike 'https://www.kurdistan24.net%';
update public.websites set rss_url = 'https://shafaq.com/rss/ar', news_in_car = true
 where rss_url is null and url ilike 'https://shafaq.com%';
