# Architecture decisions

These are evidence-based records, not claims about undocumented historical meetings.

## ADR-001: Next.js frontend

- **Status:** Confirmed current choice.
- **Evidence:** `frontend/package.json`, `frontend/src/app/`.
- **Consequences:** Browser routing and Supabase SSR/client integration live in one frontend project.
- **Open question:** Production hosting is not configured in the repository.

## ADR-002: FastAPI service with Supabase

- **Status:** Confirmed current choice.
- **Evidence:** `backend/app/main.py`, `backend/app/supabase.py`, `backend/requirements.txt`.
- **Consequences:** API code uses a server-side service-role client; ownership checks must be explicit.
- **Open question:** Full base schema and production RLS state are outside this repository.

## ADR-003: R2 object storage

- **Status:** Confirmed current choice.
- **Evidence:** `backend/app/services/r2_service.py` and video routes.
- **Consequences:** Upload/playback use presigned URLs and external storage availability is required.
- **Open question:** Retention, lifecycle, and bucket policy are not documented.

## ADR-004: Polling caption worker

- **Status:** Confirmed current choice.
- **Evidence:** `backend/app/workers/caption_worker.py`, caption migrations.
- **Consequences:** A separate supervised process and database leases replace a broker-backed queue.
- **Open question:** Production supervision and scaling policy are not configured.

## ADR-005: faster-whisper with local model reuse

- **Status:** Confirmed current choice.
- **Evidence:** `backend/app/services/caption_service.py`.
- **Consequences:** The host must provision model assets and sufficient CPU/RAM; lazy loading causes cold starts.
- **Open question:** Model revision, provenance, and measured quality are unknown.
