-- Generic Chinese is a valid BCP-47 language scope distinct from the
-- Mandarin-specific `cmn` entry seeded in the initial catalog.
insert into public.languages (code, english_name, native_name, flag_emoji)
values ('zh', 'Chinese', '中文', '🇨🇳')
on conflict do nothing;
