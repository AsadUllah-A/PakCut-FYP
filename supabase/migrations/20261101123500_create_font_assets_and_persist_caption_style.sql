create table if not exists public.font_assets (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references auth.users(id) on delete cascade,
    display_name text not null,
    family_name text not null,
    storage_key text not null unique,
    mime_type text not null,
    file_size bigint not null check (file_size > 0),
    deleted_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint font_assets_mime_type_check
        check (mime_type in ('font/ttf', 'font/otf', 'application/x-font-ttf', 'application/x-font-opentype')),
    constraint font_assets_id_user_key unique (id, user_id)
);

create index if not exists font_assets_user_active_idx
    on public.font_assets (user_id, created_at desc)
    where deleted_at is null;

alter table public.font_assets enable row level security;

drop policy if exists font_assets_owner_read on public.font_assets;
create policy font_assets_owner_read on public.font_assets
for select using (auth.uid() = user_id);

drop policy if exists font_assets_owner_write on public.font_assets;
create policy font_assets_owner_write on public.font_assets
for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop trigger if exists font_assets_updated_at on public.font_assets;
create trigger font_assets_updated_at
before update on public.font_assets
for each row execute function public.set_caption_edits_updated_at();

alter table public.caption_edits
    add column if not exists custom_font_id uuid,
    add column if not exists style jsonb not null default '{}'::jsonb;

alter table public.caption_edits
    drop constraint if exists caption_edits_style_object_check;

alter table public.caption_edits
    add constraint caption_edits_style_object_check
    check (jsonb_typeof(style) = 'object');

alter table public.caption_edits
    drop constraint if exists caption_edits_custom_font_owner_fkey;

alter table public.caption_edits
    add constraint caption_edits_custom_font_owner_fkey
    foreign key (custom_font_id, user_id)
    references public.font_assets (id, user_id)
    on delete restrict;

drop function if exists public.save_caption_edits(uuid, uuid, jsonb, bigint);

create or replace function public.save_caption_edits(
    p_video_id uuid,
    p_user_id uuid,
    p_positions jsonb,
    p_custom_font_id uuid,
    p_style jsonb,
    p_expected_version bigint
) returns table(
    version bigint,
    positions jsonb,
    custom_font_id uuid,
    style jsonb
)
language plpgsql
security definer
set search_path = public
as $$
begin
    if p_style is null or jsonb_typeof(p_style) <> 'object' then
        raise exception 'Caption style must be a JSON object';
    end if;

    if p_custom_font_id is not null
       and not exists (
           select 1
           from public.font_assets
           where id = p_custom_font_id
             and user_id = p_user_id
             and deleted_at is null
       ) then
        raise exception 'Selected font is unavailable';
    end if;

    if p_expected_version <> 0
       and not exists (
           select 1 from public.caption_edits
           where video_id = p_video_id and user_id = p_user_id
       ) then
        raise exception 'Caption edits version conflict';
    end if;

    insert into public.caption_edits(
        video_id,
        user_id,
        positions,
        custom_font_id,
        style,
        version
    )
    values (
        p_video_id,
        p_user_id,
        p_positions,
        p_custom_font_id,
        p_style,
        1
    )
    on conflict (video_id, user_id) do update
    set positions = excluded.positions,
        custom_font_id = excluded.custom_font_id,
        style = excluded.style,
        version = caption_edits.version + 1
    where caption_edits.version = p_expected_version;

    if not found then
        raise exception 'Caption edits version conflict';
    end if;

    return query
    select e.version, e.positions, e.custom_font_id, e.style
    from public.caption_edits e
    where e.video_id = p_video_id
      and e.user_id = p_user_id;
end;
$$;

revoke all on function public.save_caption_edits(uuid, uuid, jsonb, uuid, jsonb, bigint)
    from public, anon, authenticated;
grant execute on function public.save_caption_edits(uuid, uuid, jsonb, uuid, jsonb, bigint)
    to service_role;
