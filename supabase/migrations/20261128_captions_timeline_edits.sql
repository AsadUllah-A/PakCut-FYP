-- =============================================================================
-- Caption timeline edits (user-edited caption timing / text / add / delete)
--
-- The AI transcript (caption_jobs + caption_segments) stays immutable.
-- A user's edits live in a separate overlay row, one per caption job, and are
-- written through an RPC that enforces ownership and optimistic locking.
--
-- Run once in the Supabase SQL editor (single transaction).
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 0. Pre-flight guard: fail loudly if the schema is not what this migration
--    was written against, instead of silently creating a broken FK/RPC.
-- -----------------------------------------------------------------------------
do $guard$
declare
  v_missing text;
  v_wrong_type text;
begin
  select string_agg(want.t || '.' || want.c, ', ')
    into v_missing
  from (values
      ('videos', 'id'),
      ('caption_jobs', 'id'),
      ('caption_jobs', 'video_id'),
      ('caption_jobs', 'user_id'),
      ('caption_jobs', 'status')
    ) as want(t, c)
  where not exists (
    select 1
    from information_schema.columns ic
    where ic.table_schema = 'public'
      and ic.table_name = want.t
      and ic.column_name = want.c
  );

  if v_missing is not null then
    raise exception 'caption_timeline_edits migration aborted: missing column(s): %', v_missing;
  end if;

  select string_agg(ic.table_name || '.' || ic.column_name || ' is ' || ic.data_type, ', ')
    into v_wrong_type
  from information_schema.columns ic
  where ic.table_schema = 'public'
    and (
      (ic.table_name = 'videos' and ic.column_name = 'id')
      or (ic.table_name = 'caption_jobs' and ic.column_name in ('id', 'video_id', 'user_id'))
    )
    and ic.data_type <> 'uuid';

  if v_wrong_type is not null then
    raise exception 'caption_timeline_edits migration aborted: expected uuid columns, found: %', v_wrong_type;
  end if;
end
$guard$;

-- -----------------------------------------------------------------------------
-- 1. Table
-- -----------------------------------------------------------------------------
create table if not exists public.caption_timeline_edits (
  job_id     uuid primary key references public.caption_jobs (id) on delete cascade,
  video_id   uuid not null references public.videos (id) on delete cascade,
  user_id    uuid not null,
  segments   jsonb not null,
  version    integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint caption_timeline_edits_segments_is_array
    check (jsonb_typeof(segments) = 'array'),
  constraint caption_timeline_edits_version_positive
    check (version >= 1)
);

comment on table public.caption_timeline_edits is
  'User-edited caption timeline (segments + words with timing) layered over the immutable AI transcript of one caption job.';

create index if not exists caption_timeline_edits_video_user_idx
  on public.caption_timeline_edits (video_id, user_id);

-- Only the backend (service role) touches this table. RLS on + no policies
-- means anon/authenticated can never read or write it directly.
alter table public.caption_timeline_edits enable row level security;
revoke all on table public.caption_timeline_edits from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2. Save RPC: ownership check + optimistic locking in ONE atomic statement
-- -----------------------------------------------------------------------------
-- p_expected_version = 0  -> first save for this job (INSERT ... ON CONFLICT DO NOTHING)
-- p_expected_version = N  -> UPDATE ... WHERE version = N
-- Zero rows affected in either case means somebody else saved first.
create or replace function public.save_caption_timeline_edits(
  p_job_id uuid,
  p_user_id uuid,
  p_expected_version integer,
  p_segments jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_video_id   uuid;
  v_version    integer;
  v_updated_at timestamptz;
begin
  if p_segments is null or jsonb_typeof(p_segments) <> 'array' then
    raise exception 'caption_timeline_invalid_segments';
  end if;

  if jsonb_array_length(p_segments) > 2000 then
    raise exception 'caption_timeline_too_many_segments';
  end if;

  if p_expected_version is null or p_expected_version < 0 then
    raise exception 'caption_timeline_invalid_version';
  end if;

  -- The job must belong to the caller and be finished. Never trust the caller
  -- (the API layer) to have checked this.
  select j.video_id
    into v_video_id
  from public.caption_jobs j
  where j.id = p_job_id
    and j.user_id = p_user_id
    and j.status = 'completed';

  if not found then
    raise exception 'caption_timeline_job_not_editable';
  end if;

  if p_expected_version = 0 then
    insert into public.caption_timeline_edits as e
      (job_id, video_id, user_id, segments, version)
    values
      (p_job_id, v_video_id, p_user_id, p_segments, 1)
    on conflict (job_id) do nothing
    returning e.version, e.updated_at into v_version, v_updated_at;
  else
    update public.caption_timeline_edits as e
       set segments   = p_segments,
           version    = e.version + 1,
           updated_at = now()
     where e.job_id  = p_job_id
       and e.user_id = p_user_id
       and e.version = p_expected_version
    returning e.version, e.updated_at into v_version, v_updated_at;
  end if;

  if v_version is null then
    raise exception 'caption_timeline_version_conflict';
  end if;

  return jsonb_build_object('version', v_version, 'updated_at', v_updated_at);
end;
$$;

-- SECURITY DEFINER + caller-supplied p_user_id: only the backend may call this.
-- Supabase grants EXECUTE on new functions to anon/authenticated by default,
-- so they must be revoked explicitly.
revoke all on function public.save_caption_timeline_edits(uuid, uuid, integer, jsonb)
  from public, anon, authenticated;
grant execute on function public.save_caption_timeline_edits(uuid, uuid, integer, jsonb)
  to service_role;

commit;

-- =============================================================================
-- Rollback (manual):
--   drop function if exists public.save_caption_timeline_edits(uuid, uuid, integer, jsonb);
--   drop table if exists public.caption_timeline_edits;
-- =============================================================================