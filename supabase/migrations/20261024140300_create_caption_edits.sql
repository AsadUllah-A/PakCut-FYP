create table if not exists public.caption_edits (
    video_id uuid not null references public.videos(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    positions jsonb not null default '[]'::jsonb,
    version bigint not null default 0 check (version >= 0),
    updated_at timestamptz not null default now(),
    primary key (video_id, user_id)
);

alter table public.caption_edits enable row level security;

drop policy if exists caption_edits_owner_read on public.caption_edits;
create policy caption_edits_owner_read on public.caption_edits
for select using (auth.uid() = user_id);

drop policy if exists caption_edits_owner_write on public.caption_edits;
create policy caption_edits_owner_write on public.caption_edits
for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

create or replace function public.set_caption_edits_updated_at()
returns trigger
language plpgsql
as $$
begin
    new.updated_at = now();
    return new;
end;
$$;

drop trigger if exists caption_edits_updated_at on public.caption_edits;
create trigger caption_edits_updated_at
before update on public.caption_edits
for each row execute function public.set_caption_edits_updated_at();

create or replace function public.save_caption_edits(
    p_video_id uuid,
    p_user_id uuid,
    p_positions jsonb,
    p_expected_version bigint
) returns table(version bigint, positions jsonb)
language plpgsql
security definer
set search_path = public
as $$
begin
    if p_expected_version <> 0
       and not exists (
           select 1 from public.caption_edits
           where video_id = p_video_id and user_id = p_user_id
       ) then
        raise exception 'Caption edits version conflict';
    end if;

    insert into public.caption_edits(video_id, user_id, positions, version)
    values (p_video_id, p_user_id, p_positions, 1)
    on conflict (video_id, user_id) do update
    set positions = excluded.positions,
        version = caption_edits.version + 1
    where caption_edits.version = p_expected_version;

    if not found then
        raise exception 'Caption edits version conflict';
    end if;

    return query
    select e.version, e.positions
    from public.caption_edits e
    where e.video_id = p_video_id and e.user_id = p_user_id;
end;
$$;

revoke all on function public.save_caption_edits(uuid, uuid, jsonb, bigint)
    from public, anon, authenticated;
grant execute on function public.save_caption_edits(uuid, uuid, jsonb, bigint)
    to service_role;
