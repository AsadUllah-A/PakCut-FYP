# Deployment

## Verified configuration

The repository has a frontend Dockerfile based on Node 24 Alpine that runs the development server. No backend Dockerfile, Compose file, CI workflow, infrastructure-as-code, or production hosting configuration is tracked.

Required external services are Supabase Auth/Postgres, Cloudflare R2, FFmpeg/FFprobe, and a host capable of running the caption worker and its model. The worker needs access to the same `.env` values as the API.

## Operations checklist

1. Provision Supabase and apply migrations in order.
2. Provision an R2 bucket and server-side credentials.
3. Provision model assets or configure a model identifier accepted by faster-whisper.
4. Configure backend and frontend variables from [environment.md](environment.md).
5. Start the API and worker as separate supervised processes.
6. Start/build the frontend using the package scripts.
7. Verify `/`, authentication, upload, R2 playback, caption completion, and deletion.

These are operational steps, not evidence of an existing production deployment. Backup, restore, autoscaling, health checks, alerting, and restart policy are unknown. Model cold start and disk/RAM requirements also require measurement.
