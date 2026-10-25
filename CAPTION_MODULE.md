# PakCut Caption Module

This document explains how caption generation works in PakCut from the moment a
user selects a video until the captions appear in the caption editor. It is
written as a learning guide: read the **big picture** first, then follow the
numbered request flow and the file map in the repository.

## 1. What the module does

The caption module converts speech in an uploaded video into timed caption
segments:

```text
video
  -> audio
  -> speech-to-text
  -> optional Urdu-to-Roman transliteration
  -> validated timed segments
  -> database
  -> caption editor
```

Each segment contains text and may also contain production word-level timing:

```json
{
  "start": 0.42,
  "end": 2.81,
  "text": "Mujhe is project ki deadline kal submit karni hai.",
  "words": [
    {"word": "Mujhe", "start": 0.42, "end": 0.75},
    {"word": "is", "start": 0.76, "end": 0.90}
  ]
}
```

`start` and `end` are seconds from the beginning of the video. The frontend
uses segment times to show the correct text while the video is playing and can
use word times for precise word highlighting.

## 2. Main techniques used

### 2.1 Automatic speech recognition (ASR)

The project uses **Whisper through `faster-whisper`**. Whisper is a neural
speech-recognition model. It listens to the extracted audio and returns text
segments with start and end timestamps.

`faster-whisper` is an optimized implementation of Whisper based on
CTranslate2. It is used instead of calling an external transcription API, so
the model runs in the PakCut caption worker.

The model settings come from backend environment variables:

```text
CAPTION_MODEL_NAME=medium
CAPTION_DEVICE=cpu
CAPTION_COMPUTE_TYPE=int8
```

The code defaults to the `medium` model, CPU execution, and INT8 computation.
An environment variable can override these values. The uploader's text
“Powered by Whisper Large v3 Model” is only a UI label; the actual model is
the configured `CAPTION_MODEL_NAME`.

### 2.2 FFmpeg audio extraction

Whisper receives an audio file, not the original video container. FFmpeg
extracts the first audio track and converts it to:

- WAV format
- mono audio (`-ac 1`)
- 16 kHz sample rate (`-ar 16000`)

This produces a predictable input format for speech recognition. `ffprobe`
also reads the video duration so invalid caption timestamps can be clipped and
progress can be estimated.

### 2.3 Urdu transcription plus transliteration

There are two generation methods:

| Method | Whisper language | Additional step | Intended result |
| --- | --- | --- | --- |
| `direct` | Auto-detected | None | Whisper's native output |
| `transliterate` | Forced to Urdu (`ur`) | Urdu text converted to Latin/Roman script | Roman Urdu captions |

For the Urdu option selected in the uploader, the frontend sends:

```json
{"method": "transliterate"}
```

The worker first asks Whisper to recognize Urdu. Every non-empty segment is
then passed to `Urdu2RomanTransliterator`. That adapter tries the installed
transliteration packages and looks for a `lig_to_roman` or `transliterate`
function. The timestamps are not changed during transliteration.

For English, the frontend sends:

```json
{"method": "direct"}
```

Whisper returns its direct transcription and no Urdu conversion is attempted.

### 2.4 Durable asynchronous jobs

Transcription can take longer than a normal HTTP request. The API therefore
does not run the model inside the POST request. It creates a durable
`caption_jobs` row and returns immediately with status `queued`.

A separate Python worker repeatedly:

1. Claims one available job.
2. Downloads the source video.
3. Processes it.
4. Stores the segments.
5. Marks the job `completed`, or retries/fails it.

This keeps the web API responsive and allows processing to continue even after
the browser request ends.

### 2.5 Database queue, leases, and retries

Supabase stores both job state and caption segments:

- `caption_jobs` stores status, method, model settings, progress, attempts,
  errors, and worker lease information.
- `caption_segments` stores the ordered timed text.

The worker claims jobs through a PostgreSQL RPC function using
`FOR UPDATE SKIP LOCKED`. This prevents two workers from processing the same
job at the same time.

A claimed job has a lease (`lease_expires_at`) and the worker identifies
itself with `worker_id`. Progress updates also refresh the lease. If a worker
crashes, an expired job can be claimed again. Jobs are retried until
`CAPTION_MAX_ATTEMPTS` is reached, after which they become `failed`.

There is also a partial unique index allowing only one `queued` or `processing`
job for a video. This prevents accidental duplicate active jobs.

## 3. Complete request flow

### Step 1: The user selects a video

The entry point is
[VideoUploader.tsx](D:/PakCut-FYP/frontend/src/components/VideoUploader.tsx).

The component accepts a file through the picker or drag-and-drop. It validates
the file locally, creates a preview URL, and uploads the file through
`uploadVideoWorkflow`.

The browser uploads the video directly to Cloudflare R2 using a presigned URL.
The backend stores the authenticated user's `video_id` and the R2
`storage_path`. Caption generation is disabled until the upload finishes.

### Step 2: The user chooses a caption language

In the “Create Captions” popup:

- “Roman Urdu / Urdu-English Mix” selects `captionLang = "urdu"` and sends
  `method = "transliterate"`.
- “English Only” selects `captionLang = "english"` and sends
  `method = "direct"`.

The component refuses to start if there is no completed `uploadedVideoId`.

### Step 3: The API authenticates and queues the job

The frontend sends:

```text
POST /api/videos/{video_id}/captions
```

The route is implemented in
[caption.py](D:/PakCut-FYP/backend/app/api/routes/caption.py).

The route:

1. Reads the authenticated user from the JWT dependency.
2. Verifies that the video belongs to that user.
3. Verifies that the upload status is `uploaded`.
4. Checks the configured file-size limit.
5. Returns an existing active job if one already exists.
6. Otherwise inserts a new job with the configured model/device settings.

The response contains the job status and initial progress.

### Step 4: The frontend polls for progress

`VideoUploader.tsx` immediately performs a GET request and then polls once per
second while the popup is open:

```text
GET /api/videos/{video_id}/captions
```

The status can be:

```text
queued -> processing -> completed
                     \-> failed
```

The progress bar is bounded between 0 and 100. The API reports 100 only after
the segments have been saved successfully.

### Step 5: The worker claims and prepares the job

The worker is
[caption_worker.py](D:/PakCut-FYP/backend/app/workers/caption_worker.py).

It claims a job through `CaptionJobRepository.claim_next`. Then it:

1. Reads the video's R2 storage path.
2. Updates progress to 1%.
3. Downloads the video into a temporary directory.
4. Uses `ffprobe` to determine duration.
5. Updates progress to 5%.
6. Rejects videos longer than `CAPTION_MAX_DURATION_SECONDS`.
7. Calls `transcribe_video`.

Temporary files are removed automatically when the temporary-directory
context exits, including when processing raises an error.

### Step 6: The service extracts audio and transcribes it

The core implementation is
[caption_service.py](D:/PakCut-FYP/backend/app/services/caption_service.py).

`extract_audio` runs FFmpeg with the following important options:

```text
-map 0:a:0   use the first audio stream
-vn         ignore video
-ac 1       convert to mono
-ar 16000   use 16 kHz
-f wav      write WAV output
```

`FasterWhisperTranscriber` loads the model lazily. The class-level cache means
the worker can reuse one loaded model instead of loading it for every segment
or job. A lock protects model initialization when multiple threads attempt to
initialize it.

Whisper is called with:

```text
vad_filter=True
beam_size=5
word_timestamps=True
```

Voice activity detection helps ignore non-speech portions. Beam search
improves decoding quality compared with a single greedy choice. The module
requests `word_timestamps=True`, so each Whisper segment also contains a list
of words with its own `word`, `start`, and `end` values. The worker rounds these
values to two decimal places for the API/database payload. For Roman Urdu,
Urdu text is converted without changing Latin code-mixed terms. When word
timestamps are available, word text is converted independently while the full
segment caption remains authoritative, so incomplete word timestamps cannot
drop recognized words or punctuation. The original recognized segment text is
also retained internally until persistence; timing is preserved.

Language selection is configurable with `CAPTION_LANGUAGE`. The default
`auto` lets Whisper detect Urdu, English, or code-mixed speech. Set it to a
Whisper language code such as `ur` only when the input is known to be
single-language; transliteration mode does not itself force Urdu recognition.

As Whisper yields segments, the worker converts the segment end time into a
progress estimate between roughly 10% and 99%. This is why progress can move
while the model is still running.

### Step 7: Segments are validated

`validate_segments` removes segments that have:

- non-finite start or end values
- a negative start
- an end time that is not after the start
- empty text

When the video duration is known, an end time beyond the video is clipped to
the duration. Segments and words are returned in audio order, invalid word
timestamps are discarded, and text is stripped before persistence.

The Roman Urdu converter is intentionally local and deterministic. The
``urdu2roman`` 0.0.1 package previously used here performs uppercase character
substitution and drops vowel information (for example, ``میرا نام احمد ہے``
became ``MIRA NAM AHMD HE``), so it was not suitable as the production
conversion path. No audio benchmark or reference transcript is bundled with
the repository; this change therefore does not claim an ASR word-error-rate
improvement.

### Step 8: Results are persisted

The repository calls the `complete_caption_job` Supabase function with the
validated segment list. The database function:

1. Confirms that the worker still owns the processing lease.
2. Deletes any old segments for the job.
3. Inserts ordered rows into `caption_segments`.
4. Marks the job `completed`.
5. Sets progress to 100 and clears the lease/error.

The relevant repository is
[caption_repository.py](D:/PakCut-FYP/backend/app/services/caption_repository.py).

### Step 9: The caption editor displays the result

The editor is
[page.tsx](D:/PakCut-FYP/frontend/src/app/caption-edit/page.tsx).

It loads a playback URL and requests the same caption-status endpoint. While
the job is queued or processing, it polls every four seconds. When complete,
it normalizes the segment data and keeps only entries with valid text and
`end > start`.

During playback, the editor compares the video's `currentTime` with each
segment:

```text
segment.start <= currentTime <= segment.end
```

The matching segment becomes the active caption overlay. When word timestamps
are present, the editor can identify the active word inside that segment.
Older records without a `words` array remain readable; the editor estimates
word timing by dividing the segment duration equally among its words. Clicking
a caption can also seek the video to that segment's start time.

## 4. Important backend files

| File | Responsibility |
| --- | --- |
| `backend/app/api/routes/caption.py` | Authenticated POST and GET caption endpoints |
| `backend/app/schemas/caption.py` | Pydantic request, response, and segment validation |
| `backend/app/services/caption_repository.py` | Database reads, inserts, RPC calls, and job state |
| `backend/app/services/caption_service.py` | FFmpeg extraction, Whisper inference, transliteration, validation |
| `backend/app/workers/caption_worker.py` | Background polling, job execution, progress, retry handling |
| `backend/app/core/config.py` | Model, hardware, limits, retry, and FFmpeg settings |
| `supabase/migrations/20261010180000_create_caption_jobs.sql` | Job/segment tables, indexes, RLS, and queue RPCs |
| `supabase/migrations/20261010210000_add_caption_progress.sql` | Adds the progress column for existing databases |
| `supabase/migrations/20261011110000_secure_caption_rpc_lease_heartbeat.sql` | Restricts worker RPCs and refreshes leases during progress updates |

Important frontend files:

| File | Responsibility |
| --- | --- |
| `frontend/src/components/VideoUploader.tsx` | Starts the job and displays upload/caption progress |
| `frontend/src/app/caption-edit/page.tsx` | Loads, polls, normalizes, and displays timed captions |
| `frontend/src/lib/api/client.ts` | Sends authenticated API requests |

## 5. Why the design is split into these pieces

### Why not transcribe directly in the browser?

Whisper models are large and CPU/GPU intensive. Running them in the browser
would increase download size, memory usage, and device compatibility problems.
The backend worker centralizes model execution and can use a configured CPU or
CUDA device.

### Why not keep the HTTP request open?

Long-running requests are fragile: a browser can close, a proxy can time out,
and the API process would be occupied. A database-backed queue makes the work
durable and observable.

### Why store timestamps?

A plain transcript cannot synchronize text with video. Each segment's
`start_time` and `end_time` let the editor display, seek, style, and later
render captions at the correct moment.

### Why use a lease?

A worker can stop unexpectedly after claiming a job. The lease gives the
database a way to decide that the job is abandoned and make it available for
another worker.

### Why use RLS and owner checks?

Caption results are user data. The API checks video ownership, the database has
owner-only read policies, and the worker-only RPC functions are not granted to
anonymous or authenticated browser roles.

## 6. Running the module locally

Install FFmpeg and make both `ffmpeg.exe` and `ffprobe.exe` available on
`PATH`, or set `FFMPEG_BINARY` and `FFPROBE_BINARY` to absolute paths.

From the backend directory, start the API and worker together:

```powershell
cd D:\PakCut-FYP\backend
.\scripts\dev.ps1
```

The launcher starts one worker alongside the reloading API and stops that
worker when the API exits. Do not start `app.workers.caption_worker` separately
when using the launcher.

The Supabase caption migrations must be applied before creating jobs. The
backend needs its Supabase service-role configuration, and the frontend needs
its authenticated Supabase and backend URL configuration.

## 7. How to study and verify it

A useful learning sequence is:

1. Read `VideoUploader.tsx` and follow `startCaptionGeneration`.
2. Read the POST route in `caption.py`.
3. Read `CaptionJobRepository.create` and `claim_next`.
4. Read `process_job` in `caption_worker.py`.
5. Read `extract_audio`, `FasterWhisperTranscriber`, and
   `validate_segments` in `caption_service.py`.
6. Read the SQL functions that claim, complete, retry, and update jobs.
7. Read the polling and `activeCaption` logic in the caption editor.

For a real end-to-end test:

1. Upload a short video with clear speech.
2. Generate English captions with `direct`.
3. Generate Roman Urdu captions with `transliterate`.
4. Watch the worker logs while the progress value changes.
5. Compare the returned timestamps with the video.
6. Test a video with no audio and confirm it becomes failed/retried.
7. Stop the worker during processing and confirm the lease eventually allows
   the job to be reclaimed.

Accuracy should be measured with a manually verified transcript using word
error rate, character error rate, and human review. The implementation does
not claim a fixed accuracy percentage.

## 8. Limitations and useful details

- The system stores segment-level and word-level timestamps. Word-level
  timestamps are produced by Whisper and persisted in the segment's JSONB
  `words` field.
- Caption generation requires a readable first audio stream.
- The default model and hardware depend on backend configuration; the UI
  wording does not determine the model.
- CUDA support requires compatible CTranslate2, NVIDIA, CUDA, and cuDNN
  installations and is not automatically enabled.
- The caption API creates and reads caption jobs; it does not render a new
  video file with burned-in subtitles.
- The AI-edit options shown elsewhere in the uploader are separate prototype
  UI and do not currently run caption processing.
