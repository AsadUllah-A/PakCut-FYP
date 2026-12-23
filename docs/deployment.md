# Deployment

## Verified configuration

The repository has a frontend Dockerfile based on Node 24 Alpine that runs the development server. No backend Dockerfile, Compose file, CI workflow, infrastructure-as-code, or production hosting configuration is tracked.

Required external services are Supabase Auth/Postgres, Cloudflare R2, FFmpeg/FFprobe, and a host for the API and caption worker. Transcription runs on Deepgram and Roman Urdu conversion on Groq, so no local model is needed. The worker needs access to the same `.env` values as the API.

## Operations checklist

1. Provision Supabase and apply migrations in order.
2. Provision an R2 bucket and server-side credentials.
3. Create Deepgram and Groq API keys (`DEEPGRAM_API_KEY`, `GROQ_API_KEY`).
4. Configure backend and frontend variables from [environment.md](environment.md).
5. Start the API and worker, either as separate supervised processes or together with `RUN_WORKER_IN_API=true` (see below).
6. Start/build the frontend using the package scripts.
7. Verify `/`, `/health`, authentication, upload, R2 playback, caption completion, and deletion.

These are operational steps, not evidence of an existing production deployment. Backup, restore, autoscaling, health checks, alerting, and restart policy are unknown.

## Worker inside the API (Render free plan)

With `RUN_WORKER_IN_API=true` the API starts the caption worker as a background thread on startup and stops it on shutdown.

1. Add `RUN_WORKER_IN_API=true` and every worker variable, including `DEEPGRAM_API_KEY` and `GROQ_API_KEY`, to the Render service.
2. Run a single Uvicorn process. Each extra process would start its own worker and have its own media lock.
3. Stop any worker running elsewhere against the same Supabase project, or it may claim the jobs.
4. Open `/health`. It returns `200` with `"worker": "running"`, or `503` with `"worker": "stopped"` if the worker thread has died. With the setting off it returns `"worker": "disabled"`.

Locally, leave the setting off: `backend/scripts/dev.ps1` already starts the worker as its own process.

Caption jobs and video exports run one at a time inside a process to limit memory use. An export waits for a running caption job, and a queued caption job waits for a running export.

A free Render service sleeps after 15 minutes without inbound requests, which also stops the worker. For a demo or test session, schedule a request to `/health` every 10 minutes (for example with cron-job.org) and turn it off afterwards.