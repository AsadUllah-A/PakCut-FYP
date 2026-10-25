# Troubleshooting

## Frontend does not start

Run `npm install` in `frontend`, check the Node version against the package toolchain, and verify `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and the API URL. Do not print environment values.

## Backend import/start failure

Run from `backend` so `.env` is discovered. Confirm the two required Supabase variable names exist and that dependencies are installed. The API root is `http://127.0.0.1:8000/` with the default command.

## Worker is not consuming jobs

From `backend`, run `.\scripts\dev.ps1`; it starts both the reloading API and
one caption worker. Confirm the process can reach Supabase and R2,
migrations/RPC functions are applied, and the worker log level is appropriate.
Redis is not part of this implementation.

After pulling the caption-job migrations, apply
`supabase/migrations/20261024124700_disable_caption_job_retries.sql`. Caption
processing failures are terminal `failed` jobs; they are not automatically
re-queued. The frontend will then display the persisted error instead of
polling a job that keeps returning to `queued`.

## Model or FFmpeg errors

Verify the configured model path/name exists and that `ffmpeg` and `ffprobe` resolve on `PATH`, or set their absolute binary paths. Missing model assets, insufficient CPU/RAM, and cold-start latency are possible causes and require host-specific verification.

## Jobs remain queued/processing

Inspect the corresponding `caption_jobs` row and worker logs without exposing tokens or media. Check worker liveness, lease/heartbeat timestamps, database RPC migrations, source-object availability, and retry/error fields. A stalled job may require the configured lease to expire before it can be reclaimed.

## Upload, playback, or export errors

Check R2 account/bucket variable names, object permissions, signed URL generation, and the video's database status. Export-related behavior in the current worktree is not yet verified; use its tests and a disposable storage/database setup before relying on it.
