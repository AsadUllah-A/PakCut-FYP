# Environment variables

Values below are names only. Never copy real `.env` values into documentation or source control.

| Variable | Component | Required | Secret | Purpose / safe example |
| --- | --- | --- | --- | --- |
| `SUPABASE_URL` | Backend | Yes | No | Supabase project URL, `https://<project>.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Backend | Yes | Yes | Server-only Supabase service key, `<service-role-key>` |
| `CORS_ORIGINS` | Backend | Optional | No | Comma-separated origins, `http://localhost:3000` |
| `DEEPGRAM_API_KEY` | Backend/worker | Yes for captions | Yes | Deepgram API key, `<deepgram-api-key>` |
| `DEEPGRAM_MODEL` | Backend/worker | Optional | No | Deepgram model, `nova-3` |
| `DEEPGRAM_TIMEOUT_SECONDS` | Backend/worker | Optional | No | Deepgram request timeout, `120` |
| `CAPTION_MODEL_NAME` | Backend/worker | Optional | No | Model identifier/path, `medium` |
| `CAPTION_DEVICE` | Backend/worker | Optional | No | Inference device, `cpu` |
| `CAPTION_COMPUTE_TYPE` | Backend/worker | Optional | No | faster-whisper compute type, `int8` |
| `CAPTION_LANGUAGE` | Backend/worker | Optional | No | Caption language mode, `auto` |
| `CAPTION_METHOD` | Backend/worker | Optional | No | Default method, `transliterate` |
| `CAPTION_MAX_DURATION_SECONDS` | Backend/worker | Optional | No | Duration limit, `7200` |
| `CAPTION_MAX_FILE_SIZE_BYTES` | Backend/worker | Optional | No | Caption input limit, `524288000` |
| `CAPTION_MAX_CONCURRENT_JOBS` | Worker | Optional | No | Worker concurrency, `1` |
| `CAPTION_JOB_TIMEOUT_SECONDS` | Worker | Optional | No | Job timeout, `1800` |
| `CAPTION_MAX_ATTEMPTS` | Backend/worker | Optional | No | Retry cap, `3` |
| `CAPTION_RETRY_DELAY_SECONDS` | Worker | Optional | No | Retry delay, `30` |
| `CAPTION_WORKER_POLL_SECONDS` | Worker | Optional | No | Poll interval, `5` |
| `CAPTION_WORKER_LEASE_SECONDS` | Worker | Optional | No | Claim lease and liveness window, `60` |
| `FFMPEG_BINARY` | Backend/worker | Optional | No | FFmpeg executable, `ffmpeg` |
| `FFPROBE_BINARY` | Backend/worker | Optional | No | FFprobe executable, `ffprobe` |
| `CLOUDFLARE_R2_ACCOUNT_ID` | Backend | Yes for storage | No | R2 account identifier, `<account-id>` |
| `CLOUDFLARE_R2_ACCESS_KEY_ID` | Backend | Yes for storage | Yes | R2 access key, `<access-key>` |
| `CLOUDFLARE_R2_SECRET_ACCESS_KEY` | Backend | Yes for storage | Yes | R2 secret, `<secret-key>` |
| `CLOUDFLARE_R2_BUCKET_NAME` | Backend | Yes for storage | No | Bucket name, `<bucket>` |
| `NEXT_PUBLIC_SUPABASE_URL` | Frontend | Yes | No | Browser Supabase URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Frontend | Yes | No | Browser-safe anon key |
| `NEXT_PUBLIC_API_URL` | Frontend | Optional | No | Preferred API base URL |
| `NEXT_PUBLIC_BACKEND_URL` | Frontend | Optional | No | Fallback API base URL |
| `LOG_LEVEL` | Worker | Optional | No | Worker log level, `INFO` |

Backend `.env` is loaded relative to the backend process. Frontend values are read by Next.js at build/runtime according to its normal environment behavior. No safe example file or deployment manifest establishes additional variables.
