# Frontend

## Stack and commands

The frontend is Next.js `16.3.6`, React `19.2.8`, TypeScript, Tailwind CSS 4, and Supabase SSR/client packages. Scripts in `frontend/package.json` are:

```powershell
npm run dev
npm run build
npm run start
npm run lint
```

The tracked Dockerfile installs dependencies and starts `npm run dev`; it is a development-oriented image, not a verified production deployment.

## Routes and UI

App routes include `/`, `/login`, `/register`, `/auth/callback`, `/dashboard`, `/caption-edit`, `/ai-edit`, `/recent-projects`, `/profile`, `/about`, `/privacy`, `/terms`, `/support`, and `/usecases`. The API route handlers under `src/app/api/captions/` are frontend-local routes; the main upload/caption workflow calls the FastAPI service.

`VideoUploader` obtains the browser Supabase session, requests an upload URL, uploads directly to R2, calls complete-upload, and starts/polls caption generation. The caption editor displays returned segments and provides client-side editing. The current worktree contains additional export integration that has not been verified.

## API client and auth

`src/lib/api/client.ts` attaches the current Supabase access token as a Bearer token. The base URL prefers `NEXT_PUBLIC_API_URL`, then `NEXT_PUBLIC_BACKEND_URL`, then `http://127.0.0.1:8000`. Browser Supabase configuration uses `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.

## Limitations

No frontend test script is defined. Lint/build behavior and browser-to-R2 integration require local verification. Several pages are present without evidence in this repository that their backend functionality is complete.
