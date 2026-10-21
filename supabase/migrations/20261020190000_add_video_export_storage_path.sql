alter table if exists public.videos
    add column if not exists export_storage_path text;
