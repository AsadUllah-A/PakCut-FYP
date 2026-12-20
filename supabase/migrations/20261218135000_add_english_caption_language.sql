alter table public.caption_jobs
    drop constraint if exists caption_jobs_speaking_language_check;

alter table public.caption_jobs
    add constraint caption_jobs_speaking_language_check
    check (speaking_language in ('urdu', 'urdu_english_mix', 'english'));
