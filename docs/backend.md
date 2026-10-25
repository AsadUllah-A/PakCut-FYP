# Backend

## Entrypoint and structure

The application factory is `create_app` in `backend/app/main.py`; `app = create_app()` is the ASGI entrypoint. Routers are registered for `/api/auth`, `/api/videos` video routes, and `/api/videos` caption routes.

Important modules:

- `app/api/dependencies.py` — Bearer token dependency and UUID validation.
- `app/api/routes/auth.py`, `video.py`, `caption.py` — HTTP routes.
- `app/schemas/` — Pydantic request/response models.
- `app/services/caption_repository.py` — Supabase job/segment operations.
- `app/services/caption_service.py` — FFmpeg, model loading, transcription, and validation.
- `app/workers/caption_worker.py` — polling worker.
- `app/services/r2_service.py` — presigned URLs and object operations.

## Configuration

Settings are loaded from `.env` with Pydantic Settings. Required values are `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`; defaults and all known variables are in [environment.md](environment.md).

## Development

```powershell
cd backend
.\scripts\dev.ps1
pytest
```

`.\scripts\dev.ps1` starts the FastAPI development server with reload and one
caption worker process. When the server exits (including Ctrl+C), the launcher
stops the worker it started. Do not run the worker module separately when using
this command. No Redis command is applicable to the current implementation.

The worker remains a separate process rather than a FastAPI lifespan task. This
keeps Uvicorn's reload supervisor from creating duplicate workers and keeps
caption processing isolated from API request handling.

Caption-job migrations must be applied to the Supabase project. The migration
`supabase/migrations/20261024124700_disable_caption_job_retries.sql` makes
processing failures terminal `failed` jobs, so failed jobs are not
automatically re-queued.

## Authorization and errors

Protected routes use `get_current_user`. Resource queries include `user_id` ownership filters. Upload size is checked by the caption route against `caption_max_file_size_bytes`; the browser also validates a 500 MB limit. The API's service-role database client makes application-level ownership checks especially important.

## Limitations

The repository does not provide a backend container, health/readiness endpoint beyond `/`, migration runner, structured log aggregation, or integration test environment. Export-related files in the current worktree are documented as unverified.
