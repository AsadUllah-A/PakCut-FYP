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

Completed captions are loaded from the immutable transcript or the user's
`caption_timeline_edits` overlay. The editor debounces a canonical snapshot to
`PUT /api/videos/{video_id}/captions/timeline`, serializes requests, and sends
the server version for optimistic locking. Word IDs, timing, word-level font
family/weight/size/color, uploaded-font asset IDs, and explicit line-break
boundaries are stored with each word in the existing JSONB `segments` column.
Older rows default to inherited styling and no explicit line breaks; no schema
migration is needed.

The sidebar Split action partitions the selected caption immediately before the
selected word. The original segment ends at that word's start time, and a new
segment with its own ID begins at the same boundary. Word IDs, timings, and
styles are retained; the resulting segments are saved through the same
versioned timeline snapshot. Splits that would produce an empty or too-short
segment are rejected.

Word styles and any previously stored explicit line-break boundaries are also
sent to the caption export endpoint.
Uploaded font assets referenced by individual words are ownership-checked and
bundled with the packaged fonts. The ASS renderer applies word-level font
overrides and continues to honor explicit line-break data from existing
records. The sidebar Split action creates a segment rather than changing those
line-break flags.

In the sidebar, a single word click selects it and opens its word actions.
Double-click starts inline editing; a valid edit updates only that word and
rebuilds the caption's stored text from its words. Word color, size, and weight
are saved as per-word overrides in the existing timeline edit snapshot, and
clearing those overrides restores inherited caption styling.

## Recovery and gaps

Lease expiry and retry RPCs provide process-level recovery. There is no documented external supervisor, dead-letter queue, metrics, or alerting. Validate model files, FFmpeg availability, database migrations, and worker liveness manually before deployment.
