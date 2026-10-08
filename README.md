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
- Backend authentication tests covering seven authentication scenarios.

### Prototype or not connected yet

The following features are represented in the UI or product design but are not
implemented as an end-to-end processing pipeline in this repository:

- Roman Urdu or English speech-to-text caption generation.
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

The repository does not currently include Supabase migrations or a database
schema file. Create and secure the table in the Supabase project before using
the upload workflow.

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
