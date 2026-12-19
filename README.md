# Mess Management System – full stack

`backend/` (Node + Express + MongoDB, from your upload) and `frontend/` (React + Vite + TypeScript).
Not yet run end-to-end by the author: no network/MongoDB was available when this was assembled, so run the checks at the bottom first.

## Run locally (3 terminals)
First copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env` and fill them in (real `.env` files are not shipped).

```bash
# 1. MongoDB (or put an Atlas string in backend/.env -> MONGODB_URI)
docker compose up -d

# 2. API  -> http://localhost:4000
cd backend && npm install
npm run seed            # owner account + default pricing (Rs120 / Rs20)
npm run seed:demo       # optional: ~550 DEMO students + 45 days attendance
npm run dev

# 3. Web  -> http://localhost:5173
cd frontend && npm install && npm run dev
```
Login: `owner@mess.test` / `Owner@12345` (set in `backend/.env` via `SEED_ADMIN_*` before seeding; change for production).
`backend/.env` is a development file with a generated JWT secret; never reuse it in production.

Deploying to Vercel: see `DEPLOY_VERCEL.md`. Android APK: see `ANDROID.md`.

## Many mess owners, one app (admin console)
- Log in with the **Admin** tab (`admin@mess.test` / `Admin@12345` after `npm run seed`) to create mess owners: mess name, owner name, mobile, email, password. Disable/enable an owner, edit details, reset a password. Owners cannot change their own password; they ask the admin.
- Owners log in with the **Mess Owner** tab using mobile number or email. Each owner sees only their own mess: every database record carries a `messId` and all queries are scoped automatically (`backend/src/utils/tenant.ts`).
- Sessions last 1 year (`SESSION_HOURS=8760`). Resetting a password or disabling an owner signs them out immediately.
- `npm run seed` creates the admin; `npm run seed:demo` also creates "Demo Mess" with owner `owner@mess.test` / `Owner@12345`.
- Upgrading an existing single-mess database: back it up, then `cd backend && npm run migrate:tenancy` and `npm run seed`.

## How they connect
- `frontend/.env`: `VITE_USE_MOCK=false`, `VITE_API_URL=http://localhost:4000`. Set `VITE_USE_MOCK=true` to run the UI alone against the built-in mock.
- Auth is the httpOnly cookie `mess_session`; the frontend calls `/api/auth/me` on load. `backend/.env` `CORS_ORIGINS` must contain the frontend origin.
- Deploying with different domains: use `COOKIE_SAMESITE=none` (HTTPS) and the exact frontend origin in `CORS_ORIGINS`. See `backend/README.md`, `backend/docs/API.md`.

## What was changed to connect them
- Backend `routes/attendance.ts`: daily rows now include `rollNumber` (the UI shows and highlights it).
- Frontend reads the per-meal progress counts from `meta.summary` (the backend's name; they respect the search box).
- Added Dashboard, Students (search, filters, sort, pagination, add/edit, activate/deactivate) Monthly Billing (preview, generate, finalize with unmarked-day exception, adjustments, itemized print) and Payments (record with idempotency key, balance check, reverse), and Settings (pricing, history, tracking toggles; owner-only saves).

## Student detail page (`/students/:id`, mobile-first)
Open a student from the Students list. One page, in order: profile, month/year selector, attendance calendar (tap a day to correct meals), legend and completeness banner, monthly bill (generate/finalize), payment (Mark as paid / Partially paid, history), and the manual NO DUES / MONTH CLEARED checkbox.
Backend added: `POST /api/billing/invoices/:id/clearance {cleared, waive?, reason?}` (owner only, audited). Checking with a balance requires a waiver reason; the waiver is stored in `waivedAmount`, not as a payment, and unchecking restores it. Payments never tick the box.
**Differences from the spec:** attendance stays per-meal (a day counts as eaten if any tracked meal was eaten). There is no separate Mess Off status and no General Mess Closed date yet; those need new backend models.

## Frontend status
Working against the real API: login/logout/session, Dashboard, Students, Settings, Today's Attendance (search, filters, per-meal saves with retry, 409 conflict notice, bulk actions with confirmation).
**Not built in the UI yet** (the backend endpoints for all of them already exist): Student details page, Attendance Calendar, Extra Food, Reports. Billing and Payments need the real backend (no mock).

## First-run checks
1. `curl localhost:4000/health` -> `{"status":"ok","db":"up"}`.
2. Log in, open Today's Attendance, tick a meal, refresh: it must persist.
3. `cd backend && npm run typecheck && npm test`; `cd frontend && npm run build`.
