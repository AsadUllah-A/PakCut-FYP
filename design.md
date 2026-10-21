# PakCut system design

## Context

PakCut separates browser UI, synchronous API work, and long-running caption inference. Supabase provides authentication and PostgreSQL-backed persistence. Cloudflare R2 stores video objects. The API uses the Supabase service-role client, while the browser uses the Supabase public client for authentication.

## Components

| Component | Responsibility | Evidence |
| --- | --- | --- |
| Next.js frontend | Authentication UI, upload orchestration, dashboard, editor | `frontend/src/app/`, `frontend/src/lib/` |
| FastAPI API | Authenticated resource operations and job creation/status | `backend/app/main.py`, `backend/app/api/routes/` |
| Caption worker | Claims jobs, downloads media, invokes faster-whisper, persists segments | `backend/app/workers/caption_worker.py` |
| Supabase | Auth token issuer and database/RPC backend | `backend/app/supabase.py`, `supabase/migrations/` |
| R2 | Source and generated video object storage | `backend/app/services/r2_service.py` |
| Local model/FFmpeg | Inference and media processing | `backend/app/services/caption_service.py` |

## Data flow

1. The browser obtains a Supabase session and sends its access token to the API.
2. The API checks the token, verifies video ownership, and creates a caption job.
3. The worker polls `caption_jobs`, claims one job through the database RPC, downloads the source from R2, and runs transcription.
4. Segments and word timestamps are stored in `caption_segments`; the browser polls the status endpoint.
5. Editing is currently client-side. The current worktree also contains an export route that renders captions to a separate R2 object, but that path is not verified.

## Confirmed constraints

- The API uses a Supabase service-role key and therefore must remain server-side.
- The worker is a separate process; FastAPI does not launch it.
- The worker uses a lease/heartbeat model to recover jobs after worker interruption.
- The repository does not establish Redis, a queue broker, or a production topology.

## Proposed improvements

Queue supervision, explicit deployment manifests, integration tests against disposable services, and measured model/resource guidance are recommendations only, not current design decisions.
