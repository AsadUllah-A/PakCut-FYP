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
    set status = 'failed',
        error_message = p_error_message,
        lease_expires_at = null,
        completed_at = now(),
        updated_at = now()
    where id = p_job_id
      and worker_id = p_worker_id
      and status = 'processing';
end;
$$;

revoke execute on function public.retry_caption_job(uuid, text, text, integer)
    from public, anon, authenticated;

grant execute on function public.retry_caption_job(uuid, text, text, integer)
    to service_role;

notify pgrst, 'reload schema';
