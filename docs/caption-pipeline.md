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
  Worker->>Deepgram: FFmpeg audio + word-level transcription
  Deepgram-->>Worker: Urdu transcript and word timestamps
  Worker->>Groq: Contextual Roman Urdu conversion (when requested)
  Worker->>DB: progress and segments
  UI->>API: poll GET captions
```

Statuses are `queued`, `processing`, `completed`, `failed`, and `cancelled`. Active duplicate jobs are suppressed per video. Cancellation atomically transitions queued or processing jobs to `cancelled`; the worker observes that state at its existing processing checkpoints and does not complete or retry the job. The worker claims jobs with a lease, sends heartbeats, retries failures until `max_attempts`, and marks exhausted jobs failed.

## Providers and transcription

The worker probes duration, extracts mono 16 kHz WAV audio with FFmpeg, sends it
to Deepgram with Urdu recognition, word timestamps, punctuation, smart formatting,
and utterance grouping, then validates segment timing before persistence.
`urdu_english_mix` is retained as an application option, but Deepgram does not
provide a provider-specific mixed Urdu/English language code in this integration;
English tokens are preserved when Deepgram recognizes them.

For `method=transliterate`, each utterance is sent to Groq with the complete
utterance as context. Groq must return exactly one Latin-script Roman Urdu word
for every input word. Malformed, missing, split, or Urdu-script output fails
conversion rather than silently replacing the transcript with character mapping.

## Editing and export

The API returns persisted caption segments. The frontend editor changes its local representation. The current worktree includes a caption export endpoint and migration for an export path, but this audit did not execute or verify that feature.

## Recovery and gaps

Lease expiry and retry RPCs provide process-level recovery. There is no documented external supervisor, dead-letter queue, metrics, or alerting. Validate model files, FFmpeg availability, database migrations, and worker liveness manually before deployment.
