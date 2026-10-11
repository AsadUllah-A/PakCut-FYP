create extension if not exists pgcrypto;

alter table if exists public.caption_jobs
    add column if not exists progress integer not null default 0
    check (progress >= 0 and progress <= 100);

create table if not exists public.caption_jobs (
    id uuid primary key default gen_random_uuid(),
    video_id uuid not null references public.videos(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    status text not null default 'queued'
        check (status in ('queued', 'processing', 'completed', 'failed')),
    method text not null check (method in ('direct', 'transliterate')),
    model_name text not null,
    device text not null check (device in ('cpu', 'cuda')),
    compute_type text not null,
    attempts integer not null default 0 check (attempts >= 0),
    progress integer not null default 0 check (progress >= 0 and progress <= 100),
    max_attempts integer not null default 3 check (max_attempts > 0),
    error_message text,
    available_at timestamptz not null default now(),
    worker_id text,
    lease_expires_at timestamptz,
    started_at timestamptz,
    completed_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create unique index if not exists caption_jobs_active_video_idx
    on public.caption_jobs(video_id)
    where status in ('queued', 'processing');

create index if not exists caption_jobs_claim_idx
    on public.caption_jobs(status, available_at, created_at);

create index if not exists caption_jobs_owner_idx
    on public.caption_jobs(user_id, video_id, created_at desc);

create table if not exists public.caption_segments (
    id bigint generated always as identity primary key,
    job_id uuid not null references public.caption_jobs(id) on delete cascade,
    segment_index integer not null check (segment_index >= 0),
    start_time double precision not null check (start_time >= 0),
    end_time double precision not null check (end_time > start_time),
    text text not null check (length(btrim(text)) > 0),
    created_at timestamptz not null default now(),
    unique (job_id, segment_index)
);

create index if not exists caption_segments_job_idx
    on public.caption_segments(job_id, segment_index);

create or replace function public.enforce_caption_job_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    if not exists (
        select 1
        from public.videos
        where id = new.video_id and user_id = new.user_id
    ) then
        raise exception 'Caption job owner does not own the video';
    end if;
    return new;
end;
$$;

drop trigger if exists caption_jobs_owner_trigger on public.caption_jobs;
create trigger caption_jobs_owner_trigger
before insert or update of video_id, user_id on public.caption_jobs
for each row execute function public.enforce_caption_job_owner();

alter table public.caption_jobs enable row level security;
alter table public.caption_segments enable row level security;

create policy caption_jobs_owner_read on public.caption_jobs
for select using (auth.uid() = user_id);

create policy caption_segments_owner_read on public.caption_segments
for select using (
    exists (
        select 1 from public.caption_jobs
        where caption_jobs.id = caption_segments.job_id
          and caption_jobs.user_id = auth.uid()
    )
);

create or replace function public.claim_next_caption_job(
    p_worker_id text,
    p_lease_seconds integer
) returns setof public.caption_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
    selected_id uuid;
begin
    update public.caption_jobs
    set status = 'failed',
        error_message = coalesce(error_message, 'Worker lease expired after maximum attempts'),
        lease_expires_at = null,
        completed_at = now(),
        updated_at = now()
    where status = 'processing'
      and lease_expires_at < now()
      and attempts >= max_attempts;

    select id into selected_id
    from public.caption_jobs
    where attempts < max_attempts
      and available_at <= now()
      and (
          status = 'queued'
          or (status = 'processing' and lease_expires_at < now())
      )
    order by created_at
    for update skip locked
    limit 1;

    if selected_id is null then
        return;
    end if;

    return query
    update public.caption_jobs
    set status = 'processing',
        attempts = attempts + 1,
        worker_id = p_worker_id,
        lease_expires_at = now() + make_interval(secs => p_lease_seconds),
        started_at = coalesce(started_at, now()),
        updated_at = now()
    where id = selected_id
    returning *;
end;
$$;

create or replace function public.complete_caption_job(
    p_job_id uuid,
    p_worker_id text,
    p_segments jsonb
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if not exists (
        select 1 from public.caption_jobs
        where id = p_job_id and worker_id = p_worker_id and status = 'processing'
    ) then
        raise exception 'Caption job lease is not owned by this worker';
    end if;

    delete from public.caption_segments where job_id = p_job_id;
    insert into public.caption_segments(job_id, segment_index, start_time, end_time, text)
    select p_job_id, row_number() over () - 1, item.start_time, item.end_time, item.text
    from jsonb_to_recordset(p_segments) as item(start_time double precision, end_time double precision, text text);

    update public.caption_jobs
    set status = 'completed',
        progress = 100,
        error_message = null,
        lease_expires_at = null,
        completed_at = now(),
        updated_at = now()
    where id = p_job_id and worker_id = p_worker_id;
end;
$$;

create or replace function public.update_caption_job_progress(
    p_job_id uuid,
    p_worker_id text,
    p_progress integer
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    update public.caption_jobs
    set progress = greatest(0, least(99, p_progress)),
        updated_at = now()
    where id = p_job_id
      and worker_id = p_worker_id
      and status = 'processing';
end;
$$;

create or replace function public.retry_caption_job(
    p_job_id uuid,
    p_worker_id text,
    p_error_message text,
    p_retry_delay_seconds integer
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    update public.caption_jobs
    set status = case when attempts < max_attempts then 'queued' else 'failed' end,
        error_message = p_error_message,
        available_at = case
            when attempts < max_attempts then now() + make_interval(secs => p_retry_delay_seconds)
            else available_at
        end,
        lease_expires_at = null,
        completed_at = case when attempts < max_attempts then null else now() end,
        updated_at = now()
    where id = p_job_id and worker_id = p_worker_id and status = 'processing';
end;
$$;
