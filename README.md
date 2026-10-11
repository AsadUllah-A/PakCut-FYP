# PakCut

PakCut is a Final Year Project for an AI-assisted video editing platform aimed
at Desi content creators. The product vision is to help creators upload a
video, generate captions, apply automated edits, review the result, and export
the finished video from one workspace.

This repository currently contains a working frontend prototype and the first
backend slice for authenticated video uploads. The complete AI processing and
editing pipeline is not connected yet.

## Current project status

### Working

- Next.js frontend with a dark, responsive PakCut interface.
- Public landing page with product sections, feature cards, workflow
  explanation, FAQ, and calls to action.
- Supabase email/password registration and login.
- Google OAuth entry points through Supabase.
- OAuth callback route for completing browser authentication.
- Protected dashboard, profile, and workspace navigation.
- Profile name updates and logout through Supabase Auth.
- Authenticated backend JWT verification using Supabase JWKS and ES256.
- Authentication endpoint at `GET /api/auth/session`.
- Client-side video validation:
  - MP4, MOV, MKV, and WebM extensions.
  - MIME-type validation when the browser provides a MIME type.
  - Container signature validation for ISO-BMFF and EBML files.
  - Empty-file rejection.
  - Maximum file size of 500 MiB.
- Direct browser-to-Cloudflare R2 upload flow:
  1. The frontend requests an upload URL from the backend.
  2. The backend creates a user-scoped video record and presigned PUT URL.
  3. The browser uploads directly to R2 with progress reporting.
  4. The frontend confirms the upload with the backend.
- Authenticated caption jobs that download an owned uploaded video from R2,
  extract audio with FFmpeg, and transcribe it with a reusable
  `faster-whisper` Small model by default.
- Backend authentication tests covering seven authentication scenarios.

### Prototype or not connected yet

The following features are represented in the UI or product design but are not
implemented as an end-to-end processing pipeline in this repository:

- Dead-air removal.
- Filler-word removal.
- Scene detection and clip segmentation.
- Audio enhancement or noise reduction.
- Automatic reframing.
- Manual timeline editing and trimming.
- AI processing job status and progress tracking.
- Rendered output generation and final-video export/download.
- Persistent, database-backed recent-project listing.
- Project actions such as opening, editing, deleting, or downloading a stored
  project.

The dashboard's AI-edit choices currently collect UI state and log the selected
options; they do not start a backend processing job.

The backend R2 integration imports `boto3`, but `boto3` is not currently
declared in `backend/requirements.txt`. A clean backend environment may
therefore require `pip install boto3` until the dependency manifest is updated.

## Features in detail

### Authentication and account management

- Registration with full name, email, and password.
- Frontend password checks for a minimum of eight characters, including
  uppercase, lowercase, number, and special character.
- Email/password sign-in.
- Google sign-in and registration entry points.
- Redirects unauthenticated users to `/login`.
- Profile display using the user's name, email fallback, or avatar metadata.
- Profile name editing through Supabase user metadata.
- Sign-out from the profile page.

### Dashboard and upload experience

- Authenticated dashboard at `/dashboard`.
- Drag-and-drop or file-picker upload interaction.
- One-file-at-a-time upload behavior.
- Local video preview before and during upload.
- Upload progress reporting using `XMLHttpRequest`.
- Upload error and validation messages.
- Caption and AI-edit option dialogs in the uploader UI.
- Supported formats shown to users as MP4, MOV, MKV, and WebM.

### Storage and backend API

The FastAPI backend currently exposes:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/` | Health-style root response |
| `GET` | `/api/auth/session` | Return the authenticated user's canonical Supabase subject ID |
| `POST` | `/api/videos/init-upload` | Create a video record and generate a Cloudflare R2 presigned upload URL |
| `POST` | `/api/videos/complete-upload` | Mark an owned video record as uploaded |

Video objects use a user-scoped key in the following form:

```text
users/{user_id}/videos/{video_id}_{file_name}
```

The backend uses Supabase's service-role client for database operations and
Cloudflare R2's S3-compatible API for presigned uploads.

### Caption API

Caption generation reuses the existing authenticated `videos` record and R2
object; it does not add a second upload path. Jobs and segments are persisted
in Supabase, while media remains in R2.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/videos/{video_id}/captions` | Queue a caption job |
| `GET` | `/api/videos/{video_id}/captions` | Read job status and completed segments |

Both endpoints require the existing `Authorization: Bearer <supabase-token>`
header and verify that the caller owns the video. The POST body is:

```json
{"method": "transliterate"}
```

`direct` asks Whisper for its native Latin-script output. `transliterate`
transcribes Urdu and passes each segment through `urdu2roman`, preserving
segment timestamps. A completed response has this shape:

```json
{
  "video_id": "9c7b...",
  "status": "completed",
  "method": "transliterate",
  "captions": [
    {"start": 0.42, "end": 2.81, "text": "Mujhe is project ki deadline kal submit karni hai."}
  ],
  "error": null
}
```

While a job is queued or processing, the response also includes `progress`,
an integer from `0` to `99`. The worker persists this value as it downloads
and probes the video and as Whisper yields timestamped segments. Completed
jobs report `100`; failed jobs retain the last persisted value.

Invalid or out-of-range timestamps are discarded or clipped to the probed
source duration. Temporary video and WAV files are removed on success and
failure. Jobs are limited by `CAPTION_MAX_CONCURRENT_JOBS` to avoid loading
multiple Large-v3 models into an 8 GB machine. The current implementation
does not silently fall back to a smaller model. The HTTP API only schedules
jobs; a separately launched worker claims them from Supabase with
`FOR UPDATE SKIP LOCKED` semantics, a lease, and bounded retries. Expired
leases are reclaimable after a worker or host restart.

### Caption configuration and CPU testing

The caption defaults are CPU-safe (`CAPTION_DEVICE=cpu` and
`CAPTION_COMPUTE_TYPE=int8`). Add these optional values to `backend/.env` to
override them:

```env
CAPTION_MODEL_NAME=small
CAPTION_DEVICE=cpu
CAPTION_COMPUTE_TYPE=int8
CAPTION_METHOD=transliterate
CAPTION_MAX_DURATION_SECONDS=7200
CAPTION_MAX_FILE_SIZE_BYTES=524288000
CAPTION_MAX_CONCURRENT_JOBS=1
CAPTION_JOB_TIMEOUT_SECONDS=1800
FFMPEG_BINARY=ffmpeg
FFPROBE_BINARY=ffprobe
```

Apply the migration in the Supabase SQL editor or with the Supabase CLI:

```powershell
supabase db push
```

The migrations are
`supabase/migrations/20261010180000_create_caption_jobs.sql` and
`supabase/migrations/20261010210000_add_caption_progress.sql`. The second
migration is required for live percentage updates on databases that already
have the caption tables. To roll back,
run a reviewed down migration or explicitly remove the two caption tables and
functions in a controlled maintenance window; no destructive rollback script
is provided because it would delete caption results.

It creates `caption_jobs` with `id`, `video_id`, `user_id`, status, method,
model/device/compute metadata, attempts, retry timing, lease ownership, error,
and lifecycle timestamps. It creates `caption_segments` with `job_id`,
`segment_index`, `start_time`, `end_time`, text, and timestamps. Foreign keys,
an owner trigger, active-job uniqueness index, claim/owner indexes, segment
ordering index, status checks, and owner-only RLS read policies are included.

Install the Python dependencies and run the backend tests in PowerShell:

```powershell
cd D:\PakCut-FYP\backend
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe -m unittest discover -s tests -p "test*.py"
```

Start the API and caption worker in separate PowerShell windows:

```powershell
# API
cd D:\PakCut-FYP\backend
.\venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000

# Worker
cd D:\PakCut-FYP\backend
.\venv\Scripts\python.exe -m app.workers.caption_worker
```

Install FFmpeg separately and ensure both `ffmpeg.exe` and `ffprobe.exe` are
on `PATH`, or set `FFMPEG_BINARY` and `FFPROBE_BINARY` to absolute executable
paths. A short manual test uses a 30-second to 2-minute uploaded video:

1. Upload and complete the video through the existing frontend workflow.
2. POST `{"method":"direct"}` and record the response time.
3. Poll the GET endpoint until `completed` or `failed`.
4. Repeat with `{"method":"transliterate"}` on the same video.
5. Compare both caption lists with a manually verified transcript, recording
   word error rate, character error rate, English technical-term
   preservation, and human readability. Do not compare results across
   different audio or claim an accuracy percentage without measurements.

On Windows, use Task Manager's **Details** tab or this PowerShell sample to
record peak memory for the API process while a job runs:

```powershell
$process = Get-Process -Name python
while ($true) {
  $process.Refresh()
  "{0:u} {1:N0} MB" -f (Get-Date), ($process.WorkingSet64 / 1MB)
  Start-Sleep -Seconds 1
}
```

Large-v3 downloads model files on first use and may not fit comfortably in
8 GB RAM. Record model-loading time, transcription time, and observed peak
working set; no benchmark results are included until measured locally.
CUDA/GPU inference is not tested here. For `faster-whisper` CUDA inference,
install a CTranslate2 build compatible with the selected `faster-whisper`
release, NVIDIA drivers, CUDA 12.x runtime, and cuDNN 9.x libraries; ensure
the CUDA and cuDNN DLL directories are on `PATH`. Then set
`CAPTION_DEVICE=cuda` and a supported compute type such as `float16`, restart
the worker, and run the manual integration procedure. This repository has
not verified those hardware/software combinations.

### Public pages

The frontend includes the following routes:

- `/` - landing page
- `/about` - project/about information
- `/usecases` - use cases
- `/support` - support information
- `/privacy` - privacy page
- `/terms` - terms page
- `/login` - login
- `/register` - registration
- `/auth/callback` - OAuth callback
- `/dashboard` - authenticated upload workspace
- `/recent-projects` - project-list prototype
- `/profile` - authenticated profile settings

## Technology stack

### Frontend

- Next.js `16.3.6` with the App Router
- React `19.2.8`
- TypeScript
- Tailwind CSS `4`
- `lucide-react`
- Supabase JavaScript client and `@supabase/ssr`

### Backend

- FastAPI
- Pydantic Settings
- Supabase Python client
- PyJWT
- Cryptography
- Cloudflare R2 through its S3-compatible API
- Uvicorn for serving the API

### External services

- Supabase Auth
- Supabase database
- Cloudflare R2 object storage

## Repository structure

```text
PakCut-FYP/
├── frontend/
│   ├── src/app/              # Next.js routes and pages
│   ├── src/components/      # Reusable landing page and uploader components
│   ├── src/lib/api/         # Backend API clients and response types
│   ├── src/lib/supabase/    # Browser Supabase client
│   ├── src/lib/video_upload.ts
│   ├── public/               # Logo and demo media
│   └── package.json
├── backend/
│   ├── app/api/routes/       # Auth and video upload routes
│   ├── app/core/             # Settings and JWT verification
│   ├── app/schemas/          # Pydantic request/response schemas
│   ├── app/services/         # Cloudflare R2 integration
│   ├── tests/                # Backend tests
│   ├── main.py               # Backend export entry point
│   └── requirements.txt
└── README.md
```

## Prerequisites

- Node.js 20 or newer is recommended for the current Next.js version.
- npm.
- Python 3.12 or a compatible Python version.
- A Supabase project with Auth enabled.
- A Cloudflare R2 bucket and API token with permission to create objects.
- A Supabase `videos` table matching the fields used by
  `backend/app/api/routes/video.py`.

## Local setup

### 1. Clone the repository

```bash
git clone https://github.com/AsadUllah-A/PakCut-FYP.git
cd PakCut-FYP
```

### 2. Configure the frontend

```bash
cd frontend
npm install
```

Create `frontend/.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
NEXT_PUBLIC_BACKEND_URL=http://127.0.0.1:8000
```

Start the frontend:

```bash
npm run dev
```

The frontend is available at <http://localhost:3000>.

### 3. Configure the backend

From the repository root:

```bash
cd backend
python -m venv venv
```

Activate the virtual environment on Windows:

```powershell
.\venv\Scripts\Activate.ps1
```

Install the backend dependencies:

```bash
pip install -r requirements.txt
```

Create `backend/.env`:

```env
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key

CLOUDFLARE_R2_ACCOUNT_ID=your_cloudflare_account_id
CLOUDFLARE_R2_ACCESS_KEY_ID=your_r2_access_key_id
CLOUDFLARE_R2_SECRET_ACCESS_KEY=your_r2_secret_access_key
CLOUDFLARE_R2_BUCKET_NAME=your_r2_bucket_name
```

Start the API from the `backend` directory:

```bash
uvicorn app.main:app --reload --port 8000
```

The API is available at <http://127.0.0.1:8000>. The interactive OpenAPI
documentation is available at <http://127.0.0.1:8000/docs>.

> Keep service-role keys, R2 secrets, and `.env` files private. They must not
> be exposed through frontend environment variables or committed to Git.

## Database requirement

The upload route expects a Supabase table named `videos`. At minimum, the
current backend inserts and updates these columns:

- `id`
- `user_id`
- `file_name`
- `storage_path`
- `file_size`
- `status`

The repository does not include a migration for the pre-existing `videos`
table. That table must already exist for uploads. Caption persistence is
provided by
`supabase/migrations/20261010180000_create_caption_jobs.sql`; apply it only
after the existing `videos.id` and `auth.users.id` types match the migration.

## Testing and quality checks

Run the backend authentication tests from the `backend` directory:

```powershell
.\venv\Scripts\python.exe -m unittest discover -s tests -p "test*.py"
```

Run the frontend lint check from the `frontend` directory:

```bash
npm run lint
```

Create a production frontend build with:

```bash
npm run build
```

## Caption worker

Caption jobs are persisted in Supabase, but transcription runs in a separate
long-lived worker process. Start the worker alongside the FastAPI server:

```powershell
cd backend
.\venv\Scripts\python.exe run_caption_worker.py
```

The worker claims queued jobs and writes its hostname/process ID to
`caption_jobs.worker_id`. If `worker_id` remains `NULL`, the worker process is
not running or cannot connect to Supabase; the worker console will log the
claim error.

## Known limitations and next steps

1. Add a real processing service and job model for captions and AI edits.
2. Connect the uploader's selected options to backend processing endpoints.
3. Add transcription, Roman Urdu caption formatting, and caption rendering.
4. Add FFmpeg-based editing, audio processing, scene detection, and reframing.
5. Add processing progress, retries, cancellation, and failure reporting.
6. Replace the hardcoded recent-projects data with authenticated database
   queries.
7. Add output storage, playback, download, and project lifecycle operations.
8. Add Supabase migrations, row-level security policies, and deployment
   configuration.
9. Add integration tests for R2 uploads, database ownership checks, and the
   complete frontend-to-backend upload flow.
10. Add the missing password-reset route and complete the password-reset flow
    referenced by the login page.

## Academic project information

- **Project:** PakCut
- **Type:** Final Year Project (FYP)
- **Title:** An Automated AI-Powered Video Editing Tool for Desi Content
  Creators
- **University:** Riphah International University Islamabad
- **Team:** Ahmed Aziz and Asad Ullah

## License

This project is developed as an academic Final Year Project. No open-source
license has been specified yet.
