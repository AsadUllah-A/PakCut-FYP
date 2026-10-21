# Testing and validation

## Existing automated tests

Python tests are present under `backend/tests/`, including auth, caption service, caption worker, and the current worktree's export service test. The repository does not define a frontend test script or an end-to-end test suite.

## Commands

```powershell
cd backend
pytest

cd ..\frontend
npm run lint
npm run build
```

These commands were identified from the repository. Results are not claimed here unless executed in the current environment. Tests requiring real Supabase/R2 credentials or external mutations should not be run against production.

## Manual checks

With safe local services configured, verify API root, sign-in, upload initialization, direct R2 upload, completion, playback URL, caption job creation, worker completion, segment retrieval, and deletion. Check that a second user cannot access the first user's video or job.

No caption quality benchmark, Urdu/English evaluation set, load test, deployment smoke test, or recovery drill is tracked.
