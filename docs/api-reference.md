# API reference

All protected routes use `Authorization: Bearer <Supabase access token>`. Source links below are repository-relative.

| Method | Path | Auth | Request | Response / notable errors |
| --- | --- | --- | --- | --- |
| GET | `/` | No | None | `{"message": "PakCut API is running"}` |
| GET | `/api/auth/session` | Yes | None | `{user_id: UUID}` |
| POST | `/api/videos/init-upload` | Yes | `file_name: str`, `file_size: int > 0` | `201`, upload URL/path; ownership is assigned to token user |
| POST | `/api/videos/complete-upload` | Yes | `video_id: str` | `200`; verifies the user's video and completes the upload |
| GET | `/api/videos/{video_id}/playback-url` | Yes | Path `video_id` | `200` signed playback URL; `404` when not owned/found |
| POST | `/api/videos/{video_id}/captions` | Yes | `method: "direct" \| "transliterate"` | `202` job; `404`, `409`, `413`, or `503` for validation/scheduling failures |
| GET | `/api/videos/{video_id}/captions` | Yes | Path `video_id` | Latest job and segments; `404` if none |
| DELETE | `/api/videos/{video_id}` | Yes | Path `video_id` | Deletes database record and known R2 objects |
| POST | `/api/videos/{video_id}/export` | Yes | Caption segments, style, and optional `export_settings` | Returns a signed download URL; settings include quality, frame rate, and file-size preference |

The exact Pydantic models are in `backend/app/schemas/`. Caption responses include `job_id`, `video_id`, `status`, method/model/device/compute metadata, attempt/progress/timestamps, captions, and optional error. Segment fields are `start`, `end`, `text`, and `words`; words contain `word`, `start`, and `end`.

Ownership is enforced by filtering database queries on both resource ID and authenticated user ID. The API uses the Supabase service-role client, so database/RLS behavior should not be treated as a substitute for these checks.

`export_settings` accepts `quality: original | 480p | 720p | 1080p`, `frame_rate: original | 30 | 25 | 24`, and `file_size: best_quality | smaller_file`. If omitted, the export retains the prior defaults: 720p, original frame rate, and best quality.
