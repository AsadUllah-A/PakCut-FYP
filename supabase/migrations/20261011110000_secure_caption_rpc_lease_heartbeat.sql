drop function if exists public.update_caption_job_progress(uuid, text, integer);

create or replace function public.update_caption_job_progress(
    p_job_id uuid,
    p_worker_id text,
    p_progress integer,
    p_lease_seconds integer default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    update public.caption_jobs
    set progress = greatest(progress, least(99, greatest(0, p_progress))),
        updated_at = now(),
        lease_expires_at = case
            when p_lease_seconds is not null
                then now() + make_interval(secs => p_lease_seconds)
            else lease_expires_at
        end
    where id = p_job_id
      and worker_id = p_worker_id
      and status = 'processing';
end;
$$;

revoke execute on function public.claim_next_caption_job(text, integer)
    from public, anon, authenticated;
revoke execute on function public.complete_caption_job(uuid, text, jsonb)
    from public, anon, authenticated;
revoke execute on function public.update_caption_job_progress(uuid, text, integer, integer)
    from public, anon, authenticated;
revoke execute on function public.retry_caption_job(uuid, text, text, integer)
    from public, anon, authenticated;

grant execute on function public.claim_next_caption_job(text, integer)
    to service_role;
grant execute on function public.complete_caption_job(uuid, text, jsonb)
    to service_role;
grant execute on function public.update_caption_job_progress(uuid, text, integer, integer)
    to service_role;
grant execute on function public.retry_caption_job(uuid, text, text, integer)
    to service_role;

notify pgrst, 'reload schema';
