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

The editor and export keep this persisted percentage format for existing captions,
but convert positions to pixels on the rotation-corrected display-frame stage
before rendering. The preview scales that pixel-sized stage uniformly to fit the
available viewport; custom and packaged font faces are loaded before caption
layout, and export font sizes use the selected face's fontTools cell-height ratio
to convert CSS em sizes to libass sizes.

The sidebar Split action isolates the selected word as its own caption segment.
Words before and after it remain in separate segments when present. Segment
boundaries use the selected word's timestamps, and word IDs, timings, and
styles are retained. The resulting segments are saved through the same
versioned timeline snapshot. A split is rejected if the selected word overlaps
an adjacent word and cannot be isolated without creating conflicting captions.
The selected word's actions also allow merging its caption with the next
caption in time. Word records and timings are preserved in chronological order.
The timeline Add Caption action inserts at the current playhead only when the
requested time has an available non-overlapping slot.

Use Add words before/after on a selected word to insert a word or phrase into
the same caption. New words inherit the selected word's style and are timed
within the unused gap to the selected word's neighbor; insertion is rejected
when that gap is too short.

Word styles and any previously stored explicit line-break boundaries are also
sent to the caption export endpoint.

## Noun Pop template

`PUT /api/videos/{video_id}/caption-template` selects a stored video template.
Selecting `noun_pop` after transcription completes queues a separate Groq
enrichment job; `GET /api/videos/{video_id}/caption-template` reports its status.
The worker stores `roman_text`, `urdu_text`, `emphasis`, and `enriched_from`
per caption in the existing timeline JSONB overlay without changing the source
`text`. Results are applied only when the source text still matches. Timeline
edits that change `text` invalidate stale Roman/Urdu enrichment; user emphasis
overrides and explicit removals remain intact. The enrichment RPC preserves
those user-owned values when fresh enrichment is applied.

Noun Pop uses the same timestamp-based page chunking, line layout, group drag,
word drag, sizing, and transition path as other templates. The Urdu tokens map
to timed words by order only when the token and word counts match exactly. On
a mismatch, preview and export use the timestamped source words rather than
guessing Urdu timestamps. A user-edited Urdu line follows the same exact-count
rule. The oversized emphasis is a separate overlay anchored to a timed word ID
(with its timestamp retained as a fallback if that word is later edited).

Emphasis source (`auto` or `user`), removal state, anchor word ID, and anchor
time are stored in the existing caption timeline JSONB. Noun-group and
independently moved emphasis positions use the existing `caption_edits`
positions JSONB with `noun` and `emphasis` scopes. The size slider remains in
the persisted caption style; its default comes from
`shared/caption_templates.json` and scales both template size ratios. No table
or row migration is needed, and older rows continue to use their template
defaults. A migration updates the enrichment RPC so re-enrichment cannot
overwrite user values.

The emphasis uses Anton for Latin script and Noto Nastaliq Urdu for Arabic
script in both preview and ASS export. Preview waits for those faces to load;
export prepares the same bundled font files and uses their fontTools metrics
for libass sizing. Noun Pop chunks never count the oversized emphasis as a
timed word. A custom emphasis can be any typed word, including one absent from
the transcript; removing it stores a user-owned removal marker so automatic
detection cannot restore it. The bundled fonts and their OFL license files
are in the backend and frontend font directories.

The Silver Chrome template persists its metallic-effect flag with the caption
style. The editor uses a clipped silver CSS gradient with bevel and extrusion
shadows; export emits multiple clipped ASS text layers for the gradient and
dark extrusion, then renders those live text layers through libass. It does not
rasterize the caption text, so word timing, positions, wrapping, and RTL shaping
continue through the existing export layout.
Uploaded font assets referenced by individual words are ownership-checked and
bundled with the packaged fonts. The ASS renderer applies word-level font
overrides and continues to honor explicit line-break data from existing
records. The sidebar Split action creates a segment rather than changing those
line-break flags.

In the sidebar, a single word click selects it and opens its word actions.
Double-click starts inline editing. A word or phrase replaces the selected
word; phrases become individually editable word records timed evenly within
the original word's time range. Word color, size, and weight are saved as
per-word overrides in the existing timeline edit snapshot, and clearing those
overrides restores inherited caption styling. Clearing a word and committing
the edit removes that word; if it was the caption's only word, the now-empty
caption segment is removed too.

When the editor loads captions, long utterance segments are split into
sentence- and phrase-sized caption segments using the existing word records.
Words retain their IDs, order, timestamps, and styles; segment boundaries use
the adjacent word timestamps. The resulting timeline is saved through the
existing versioned timeline overlay, and already-appropriate short
single-sentence captions are left intact.

## Recovery and gaps

Lease expiry and retry RPCs provide process-level recovery. There is no documented external supervisor, dead-letter queue, metrics, or alerting. Validate model files, FFmpeg availability, database migrations, and worker liveness manually before deployment.
