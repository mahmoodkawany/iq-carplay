-- -----------------------------------------------------------------------------
-- "My music": the phone's own MP3s, played in the app and in Android Auto (app 1.1.0+).
-- Older app versions do not know the type and simply don't show the section.
-- -----------------------------------------------------------------------------
alter table public.app_sections drop constraint app_sections_type_check;
alter table public.app_sections add constraint app_sections_type_check check (type in (
  -- built-in modules
  'youtube', 'live_tv', 'quran', 'maps', 'websites', 'contacts', 'radio',
  'notifications', 'favorites', 'my_subscription', 'settings', 'music',
  -- generic dynamic types
  'webview', 'video', 'hls', 'audio', 'external_link', 'api_list'));

insert into public.app_sections (key, type, title_ar, title_ku, title_en, icon, color, sort_order, is_premium, is_system, min_app_version)
values ('music', 'music', 'موسيقاي', 'مۆسیقاکەم', 'My music', 'music', '#FF2D55', 75, true, true, 2)
on conflict (key) do nothing;
