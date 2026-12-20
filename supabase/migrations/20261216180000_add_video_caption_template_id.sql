alter table public.videos
    add column if not exists template_id text;
