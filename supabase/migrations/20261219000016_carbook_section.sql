-- -----------------------------------------------------------------------------
-- "Car logbook" (دفتر السيارة): oil change by kilometres or months, insurance and
-- annual registration reminders. Kept on the phone only (app 1.2.0+, versionCode 4).
-- Older app versions do not know the type and simply don't show the section.
-- -----------------------------------------------------------------------------
alter table public.app_sections drop constraint app_sections_type_check;
alter table public.app_sections add constraint app_sections_type_check check (type in (
  -- built-in modules
  'youtube', 'live_tv', 'quran', 'maps', 'websites', 'contacts', 'radio',
  'notifications', 'favorites', 'my_subscription', 'settings', 'music', 'carbook',
  -- generic dynamic types
  'webview', 'video', 'hls', 'audio', 'external_link', 'api_list'));

insert into public.app_sections (key, type, title_ar, title_ku, title_en, icon, color, sort_order, is_premium, is_system, min_app_version)
values ('carbook', 'carbook', 'دفتر السيارة', 'دەفتەری ئۆتۆمبێل', 'Car logbook', 'car-wrench', '#00A86B', 78, false, true, 4)
on conflict (key) do nothing;
