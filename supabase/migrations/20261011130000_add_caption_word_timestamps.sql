alter table public.caption_segments
    add column if not exists words jsonb not null default '[]'::jsonb;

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
    insert into public.caption_segments(
        job_id, segment_index, start_time, end_time, text, words
    )
    select
        p_job_id,
        row_number() over () - 1,
        item.start_time,
        item.end_time,
        item.text,
        coalesce(item.words, '[]'::jsonb)
    from jsonb_to_recordset(p_segments) as item(
        start_time double precision,
        end_time double precision,
        text text,
        words jsonb
    );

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
