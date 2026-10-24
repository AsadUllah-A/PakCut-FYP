# Database

## Technology and evidence

The backend uses Supabase's Python client against Supabase/PostgreSQL. This repository contains caption migrations but does not contain the base `videos` table migration, so the complete production schema cannot be reconstructed here.

## Caption schema

`caption_jobs` includes a UUID, `video_id` and `user_id` foreign keys, status, method, model/device/compute metadata, attempts, progress, timestamps, lease fields, and error information. `caption_segments` belongs to a job and stores segment index, start/end times, text, and optional word timestamps.

Migrations add indexes for active-job uniqueness, claiming, ownership, and segment lookup. Jobs and segments have cascade deletion relationships. A trigger checks job ownership against the related video. RLS is enabled with owner-read policies; worker RPC functions perform controlled claim, heartbeat, progress, completion, retry, and failure operations.

## Migration ordering

Apply files in timestamp/name order:

1. `20261010180000_create_caption_jobs.sql`
2. `20261010210000_add_caption_progress.sql`
3. `20261011110000_secure_caption_rpc_lease_heartbeat.sql`
4. `20261011130000_add_caption_word_timestamps.sql`
5. `20261020190000_add_video_export_storage_path.sql` (current worktree, unverified)
6. `20261023180000_add_caption_cancellation.sql`

No Supabase CLI configuration is tracked, so the exact deployment command is unknown. Do not infer production state from migration files alone.

## Access and lifecycle

The backend service-role client bypasses normal RLS and relies on explicit ownership predicates. Caption rows cascade from videos/jobs. Video deletion code removes source/export objects before deleting the database record; failure/recovery behavior for partial deletion is not fully documented.
