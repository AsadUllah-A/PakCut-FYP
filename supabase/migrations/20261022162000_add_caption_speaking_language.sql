alter table public.caption_jobs
    add column if not exists speaking_language text not null default 'urdu';

alter table public.caption_jobs
    add constraint caption_jobs_speaking_language_check
    check (speaking_language in ('urdu', 'urdu_english_mix'));
