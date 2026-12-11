# TEAM 35 — Find Your People. Build Something Great.

React + Vite + TypeScript + Tailwind frontend (Stitch design tokens), FastAPI backend (Gemini, TF-IDF matching, OR-Tools team optimiser), Supabase (Postgres, Auth, RLS, Storage).

## Architecture
- **Frontend** talks to Supabase directly for CRUD (RLS enforces access) and to the FastAPI backend for AI analysis, matching, and team generation.
- **Backend** needs no service-role key: it verifies the user's Supabase JWT and forwards it to PostgREST, so every query is still subject to RLS. Discovery reads all visible students in bounded PostgREST range requests before applying filters and returning API pages.
- **Profile writes** use the authenticated `save_student_profile` RPC. Profile fields, skills, interests, and experience are committed together; the RPC requires migration `0004_atomic_student_profile.sql`.
- **Workflow integrity** (accept application, respond to invitation, publish teams, join classroom) lives in `security definer` SQL functions with row locks and a `CHECK (open_positions >= 0)` constraint.
- **Privacy**: `projects` (private description/problem statement) is readable only by owner/members; `project_public_listings` holds only explicitly approved text.

## Setup
1. Supabase SQL editor — run in order: `supabase/migrations/0001_schema.sql`, `0002_storage.sql`, `0003_reference_data.sql`, and `0004_atomic_student_profile.sql`, then (optional demo data) `supabase/seed_demo.sql`.
   Supabase → Authentication: enable Email (and Google if wanted); add your Vercel URL to Redirect URLs. Demo users are created pre-confirmed.
2. Backend: `cd backend && cp .env.example .env` (fill values) `&& pip install -r requirements.txt && uvicorn app.main:app --reload`
3. Frontend: `cd frontend && cp ../.env.example .env.local` (fill VITE_*) `&& npm install && npm run dev`

Demo logins (after seed): `organizer@demo.team35.app` and `student1@demo.team35.app` … `student60@…`, password `Team35Demo!`. Classroom code `DEMO35` (60 students) — generate 12 teams of 5.

## Deploy
- Frontend → Vercel (root `frontend`, `vercel.json` included). Env: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL`.
- Backend → Render/Railway/Fly using `backend/Dockerfile` (`render.yaml` included). OR-Tools + scikit-learn exceed Vercel's Python function size limit, so the API is hosted separately.

## Tests
- `cd backend && pytest` — team formation (60→12×5, 62 uneven, exclusions, determinism, previous-teammate avoidance), matching, Gemini validation.
- `psql … -f supabase/tests/rls_test.sql` — RLS/privacy/application/invitation/publish checks (run after migrations + seed).
- `cd frontend && npm run build` — TypeScript + production build.

## API (FastAPI, `/api`)
`GET /health` · `POST /projects/analyze` · `GET /projects/{id}/requirements` · `GET /projects/{id}/recommendations` · `POST /projects/{id}/recommendations/analyze` · `POST /students/recommendations` · `GET /students/filters` · `GET /students/discover` · `POST /classrooms/{id}/generate-teams` · `GET /matching-sessions/{id}` · `POST /matching-sessions/{id}/edit` · `POST /matching-sessions/{id}/publish` · `GET /matching-sessions/{id}/export.csv`. Interactive docs at `/docs`.

Student discovery accepts `q`, comma-separated `skills` with `skill_mode=ANY|ALL`, `experience_level` (a stored skill proficiency), `college`, `department`, `location`, `interest`/`interests`, `experience`, `min_experience`, `availability_min`/`availability_max`, `preferred_roles`, `project_id`, `page`, `page_size`, `sort_by`, and `sort_order`. The frontend's availability filters use recorded weekly hours only; weekdays, weekends, and real-time availability are not stored. `GEMINI_API_KEY` is only needed for analysis and AI-ranked recommendations; manual discovery and saved-project matching do not depend on Gemini.

The Find Teammates screen uses `/students/filters`, `/students/discover`, `/students/recommendations`, and `/projects/{id}/recommendations/analyze`, plus the authenticated `projects` and `collaboration_invitations` tables. Production builds require `VITE_API_BASE_URL`; the build fails if it is missing or points at localhost.
