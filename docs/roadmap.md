# Roadmap and observed gaps

## Current capabilities

- Supabase-authenticated Next.js UI.
- Presigned R2 upload/playback workflow.
- FastAPI caption job creation/status endpoints.
- Separate polling worker with leases, progress, retries, word timestamps, and local faster-whisper inference.
- Caption editor UI.

## Partial or unverified capabilities

- Captioned-video export exists in the current worktree but has not been verified end-to-end.
- Base video schema and deployment state are external to this repository.
- Several UI pages and marketing claims are not evidence of completed backend capabilities.

## Observed technical debt

- No tracked production deployment, Compose stack, CI, service supervision, metrics, or alerting.
- No frontend automated tests or end-to-end tests.
- No measured model accuracy, throughput, RAM, or recovery objectives.
- No documented backup/restore or storage-retention policy.

## Suggested future work

Treat these as proposals: add integration tests with disposable services, document/provision deployment, add observability and worker supervision, establish model provenance/evaluation, and verify export with safe fixtures.
