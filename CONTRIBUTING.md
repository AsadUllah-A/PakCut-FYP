# Contributing

## Prerequisites

Install the backend Python dependencies, frontend Node/npm dependencies, FFmpeg/FFprobe, and safe local Supabase/R2 configuration. Never commit `.env`, credentials, model secrets, or generated media.

## Workflow

Work from a feature branch as a recommendation; repository policy is not otherwise documented. Keep changes focused and preserve existing ownership checks. Update the relevant documentation when routes, schemas, environment variables, migrations, startup commands, or worker behavior change.

## Validation

```powershell
cd backend
pytest

cd ..\frontend
npm run lint
npm run build
```

Do not use production credentials or destructive migrations for local validation. For caption changes, include unit coverage for timing, failure, and retry behavior where practical.

## Pull request checklist

- Explain behavior and scope.
- Add/update tests for changed behavior.
- Update API/environment/database documentation.
- Confirm no secrets or generated artifacts are included.
- Report commands run and their observed results.
- Call out unverified deployment or external-service assumptions.
