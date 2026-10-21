# PakCut

PakCut is a Next.js web application and FastAPI service for uploading videos and generating editable captions for Urdu/Roman Urdu and English speech. The repository currently contains an implemented upload flow, caption API, a separate caption worker, a caption editor, and an in-progress captioned-video export path.

## Current status

| Area | Status |
| --- | --- |
| Frontend | Implemented; local development and production scripts are present |
| API | Implemented FastAPI application with auth, upload, caption, playback, delete, and export routes |
| Caption worker | Implemented as a separately launched polling process |
| Caption persistence | Implemented through Supabase migrations and RPC functions |
| Caption export | Present in the current worktree, but not yet verified by this audit |
| Production deployment | Unknown; no production hosting or compose configuration is tracked |

## Architecture

```mermaid
flowchart LR
  Browser --> Next[Next.js frontend]
  Next -->|Bearer token| API[FastAPI API]
  Next -->|browser auth| Supabase[Supabase Auth/DB]
  API --> Supabase
  API --> R2[Cloudflare R2]
  API --> Jobs[(caption_jobs)]
  Worker[caption_worker process] --> Jobs
  Worker --> R2
  Worker --> Whisper[faster-whisper / local model]
```

The worker is not started by FastAPI. It must run as a separate process. Redis is not used by the current caption implementation.

## Repository layout

- `frontend/` — Next.js application and browser-side Supabase client.
- `backend/app/` — FastAPI application, routes, schemas, services, and worker.
- `backend/tests/` — Python tests.
- `backend/models/` — checked-in model assets/directories referenced by the caption implementation.
- `supabase/migrations/` — database schema, policies, and caption worker RPC migrations.
- `CAPTION_MODULE.md` — earlier caption-module notes; current source remains authoritative.
- `docs/` — detailed architecture, API, operations, security, and testing documentation.

## Prerequisites

- Node.js/npm compatible with the frontend toolchain (the Dockerfile uses Node 24 Alpine).
- Python compatible with the pinned backend dependencies.
- FFmpeg and FFprobe available on `PATH`, or configured with `FFMPEG_BINARY` and `FFPROBE_BINARY`.
- A Supabase project and the required database migrations applied.
- A Cloudflare R2 bucket and credentials.
- A provisioned faster-whisper model. See [caption pipeline](docs/caption-pipeline.md).

Do not commit `.env` files or credentials. See [environment reference](docs/environment.md).

## Local setup

### Backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload
```

The backend loads `.env` from its working directory and requires `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` at import time.

### Caption worker

In a second terminal, with the backend environment active:

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
python -m app.workers.caption_worker
```

### Frontend

```powershell
cd frontend
npm install
npm run dev
```

The default development URL is `http://localhost:3000`. Configure the public Supabase variables and backend URL as described in [frontend documentation](docs/frontend.md).

### Database and storage

Apply the files in `supabase/migrations/` using the normal Supabase migration workflow for the project. The repository does not include a Supabase config or a tested one-command migration command. Configure R2 before using upload or playback.

## Validation

```powershell
cd backend
pytest

cd ..\frontend
npm run lint
npm run build
```

These commands are documented entrypoints; this audit does not claim they passed unless run separately. See [testing](docs/testing.md).

## Documentation

- [Documentation index](docs/documentation-index.md)
- [Architecture](docs/architecture.md) and [design](design.md)
- [Backend](docs/backend.md), [frontend](docs/frontend.md), and [API reference](docs/api-reference.md)
- [Caption pipeline](docs/caption-pipeline.md)
- [Database](docs/database.md) and [deployment](docs/deployment.md)
- [Environment variables](docs/environment.md)
- [Security](docs/security.md), [testing](docs/testing.md), and [troubleshooting](docs/troubleshooting.md)
- [Decisions](docs/decisions.md), [roadmap](docs/roadmap.md), and [contributing](CONTRIBUTING.md)
- [Changelog](CHANGELOG.md)

## Known limitations

- No tracked Docker Compose, backend Dockerfile, CI workflow, or verified production deployment exists.
- The caption worker is a long-running process with polling and must be supervised externally.
- Caption quality, export behavior, resource limits, and production restart/recovery have not been benchmarked by this audit.
- The current worktree contains unverified export-related source, test, and migration changes; those changes are intentionally not modified by this documentation task.
