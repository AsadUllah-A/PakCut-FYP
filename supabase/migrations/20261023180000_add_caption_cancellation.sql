alter table public.caption_jobs
    drop constraint if exists caption_jobs_status_check;

alter table public.caption_jobs
    add constraint caption_jobs_status_check
    check (status in ('queued', 'processing', 'completed', 'failed', 'cancelled'));
