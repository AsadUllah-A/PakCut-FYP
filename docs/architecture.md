# Technical architecture

## Process topology

The local development workflow uses one launcher for the API and worker, plus
the frontend process:

```mermaid
flowchart TB
  FE[Next.js dev/server] --> API[uvicorn app.main:app --reload]
  API --> DB[(Supabase Postgres)]
  API --> AUTH[Supabase Auth]
  API --> STORE[Cloudflare R2]
  Launcher[backend/scripts/dev.ps1] --> API
  Launcher --> Worker[caption worker process]
  Worker --> DB
  Worker --> STORE
  Worker --> MODEL[Local faster-whisper model]
```

`backend/scripts/dev.ps1` owns the API and one worker process for local
development and stops the worker when the API process exits. The worker is not
started by FastAPI, so Uvicorn reloads do not create additional workers.
There is no tracked Compose file, backend container definition, CI workflow, or
Redis integration. Production topology is therefore unknown.

## Request lifecycle

`get_current_user` extracts an HTTP Bearer token, verifies it with `app.core.security.verify_access_token`, and validates the `sub` claim as a UUID. Video and caption routes then query by both resource ID and authenticated user ID. The API uses Supabase's service-role client for database calls.

## Background lifecycle

Caption creation inserts a `queued` row. The worker polls every `caption_worker_poll_seconds`, claims work through `claim_next`, renews its lease during processing, and writes progress. Completion persists segments and marks the job completed. Processing errors use `retry_or_fail`; the configured maximum is three attempts by default.

## Persistence and storage

Source media is stored in R2 under user/video keys. Database migrations define `caption_jobs` and `caption_segments`, indexes, ownership triggers, RLS read policies, and worker RPC functions. The base `videos` table is referenced but its creation is outside this repository's migrations.

## Error boundaries

FastAPI returns explicit HTTP errors for missing/unfinished/oversized videos and missing jobs. Worker failures are converted to job error state or retry state. Detailed operational logs are emitted by the worker; no centralized log or metrics system is configured.
