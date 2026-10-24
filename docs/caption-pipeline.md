# Caption pipeline

## API contract

- `POST /api/videos/{video_id}/captions` accepts `{ "method": "direct" | "transliterate" }` and returns `202` with a job response.
- `GET /api/videos/{video_id}/captions` returns the latest job and persisted segments.

Both require a Bearer token and verify that the authenticated user owns an uploaded video. See [API reference](api-reference.md) for fields and status codes.

## Lifecycle

```mermaid
sequenceDiagram
  participant UI
  participant API
  participant DB
  participant Worker
  participant R2
  UI->>API: POST captions
  API->>DB: insert queued job
  Worker->>DB: claim leased job
  Worker->>R2: download source
  Worker->>Worker: FFmpeg audio + faster-whisper
  Worker->>DB: progress and segments
  UI->>API: poll GET captions
```

Statuses are `queued`, `processing`, `completed`, `failed`, and `cancelled`. Active duplicate jobs are suppressed per video. Cancellation atomically transitions queued or processing jobs to `cancelled`; the worker observes that state at its existing processing checkpoints and does not complete or retry the job. The worker claims jobs with a lease, sends heartbeats, retries failures until `max_attempts`, and marks exhausted jobs failed.

## Model and inference

`FineTunedRomanWhisperTranscriber` in `backend/app/services/caption_service.py` loads `faster_whisper.WhisperModel` lazily and reuses a process-level model for the `(model_path, device, compute_type)` key. Defaults are model name `medium`, device `cpu`, and compute type `int8`; the checked-in repository also contains model directories. The exact provenance/revision of those weights is not established.

The transcriber enables word timestamps and uses a Roman Urdu/English-oriented prompt. `method=transliterate` applies the repository's Urdu transliteration behavior; `direct` skips that method. This is implementation behavior, not a measured accuracy claim.

The worker first probes duration, extracts audio with FFmpeg, transcribes, validates segment timing, updates progress, and persists segment text plus word timestamps. Model loading, cold-start time, RAM, CPU throughput, and quality have not been benchmarked.

## Editing and export

The API returns persisted caption segments. The frontend editor changes its local representation. The current worktree includes a caption export endpoint and migration for an export path, but this audit did not execute or verify that feature.

## Recovery and gaps

Lease expiry and retry RPCs provide process-level recovery. There is no documented external supervisor, dead-letter queue, metrics, or alerting. Validate model files, FFmpeg availability, database migrations, and worker liveness manually before deployment.
