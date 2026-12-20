begin;

create table if not exists public.caption_enrichment_jobs (
    id uuid primary key default gen_random_uuid(),
    video_id uuid not null references public.videos (id) on delete cascade,
    user_id uuid not null references auth.users (id) on delete cascade,
    caption_job_id uuid not null references public.caption_jobs (id) on delete cascade,
    captions jsonb not null check (jsonb_typeof(captions) = 'array'),
    status text not null default 'queued'
        check (status in ('queued', 'processing', 'completed', 'failed')),
    attempts integer not null default 0 check (attempts >= 0),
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

create unique index if not exists caption_enrichment_jobs_active_video_idx
    on public.caption_enrichment_jobs (video_id)
    where status in ('queued', 'processing');

create index if not exists caption_enrichment_jobs_owner_idx
    on public.caption_enrichment_jobs (user_id, video_id, created_at desc);

alter table public.caption_enrichment_jobs enable row level security;
revoke all on table public.caption_enrichment_jobs from public, anon, authenticated;

create or replace function public.claim_next_caption_enrichment_job(
    p_worker_id text,
    p_lease_seconds integer
) returns setof public.caption_enrichment_jobs
language plpgsql
security definer
set search_path = public
as $$
declare
    selected_id uuid;
begin
    update public.caption_enrichment_jobs
       set status = 'failed',
           error_message = coalesce(error_message, 'Worker lease expired after maximum attempts'),
           lease_expires_at = null,
           completed_at = now(),
           updated_at = now()
     where status = 'processing'
       and lease_expires_at < now()
       and attempts >= max_attempts;

    select id
      into selected_id
      from public.caption_enrichment_jobs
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
    update public.caption_enrichment_jobs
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

create or replace function public.apply_caption_enrichment_results(
    p_job_id uuid,
    p_worker_id text,
    p_results jsonb
) returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_caption_job_id uuid;
    v_user_id uuid;
begin
    if p_results is null or jsonb_typeof(p_results) <> 'array' then
        raise exception 'caption_enrichment_invalid_results';
    end if;

    select caption_job_id, user_id
      into v_caption_job_id, v_user_id
      from public.caption_enrichment_jobs
     where id = p_job_id
       and worker_id = p_worker_id
       and status = 'processing'
     for update;

    if not found then
        raise exception 'caption_enrichment_job_not_leased';
    end if;

    update public.caption_timeline_edits as edits
       set segments = coalesce(
               (
                   select jsonb_agg(
                       case
                           when matched.result is not null
                                and coalesce(item.segment ->> 'enriched_from', '')
                                    is distinct from item.segment ->> 'text'
                           then item.segment || jsonb_build_object(
                               'roman_text', matched.result ->> 'roman_text',
                               'urdu_text', matched.result ->> 'urdu_text',
                               'emphasis', matched.result -> 'emphasis',
                               'enriched_from', matched.result ->> 'source_text'
                           )
                           else item.segment
                       end
                       order by item.ordinality
                   )
                     from jsonb_array_elements(edits.segments)
                          with ordinality as item(segment, ordinality)
                     left join lateral (
                         select result.value as result
                           from jsonb_array_elements(p_results) as result(value)
                          where result.value ->> 'id' = item.segment ->> 'id'
                            and result.value ->> 'source_text' = item.segment ->> 'text'
                          limit 1
                     ) as matched on true
               ),
               '[]'::jsonb
           ),
           version = edits.version + 1,
           updated_at = now()
     where edits.job_id = v_caption_job_id
       and edits.user_id = v_user_id;

    if not found then
        raise exception 'caption_enrichment_timeline_missing';
    end if;

    update public.caption_enrichment_jobs
       set status = 'completed',
           error_message = null,
           lease_expires_at = null,
           completed_at = now(),
           updated_at = now()
     where id = p_job_id
       and worker_id = p_worker_id
       and status = 'processing';
end;
$$;

create or replace function public.fail_caption_enrichment_job(
    p_job_id uuid,
    p_worker_id text,
    p_error_message text
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    update public.caption_enrichment_jobs
       set status = 'failed',
           error_message = left(p_error_message, 1000),
           lease_expires_at = null,
           completed_at = now(),
           updated_at = now()
     where id = p_job_id
       and worker_id = p_worker_id
       and status = 'processing';
end;
$$;

revoke all on function public.claim_next_caption_enrichment_job(text, integer)
    from public, anon, authenticated;
revoke all on function public.apply_caption_enrichment_results(uuid, text, jsonb)
    from public, anon, authenticated;
revoke all on function public.fail_caption_enrichment_job(uuid, text, text)
    from public, anon, authenticated;
grant execute on function public.claim_next_caption_enrichment_job(text, integer)
    to service_role;
grant execute on function public.apply_caption_enrichment_results(uuid, text, jsonb)
    to service_role;
grant execute on function public.fail_caption_enrichment_job(uuid, text, text)
    to service_role;

commit;
