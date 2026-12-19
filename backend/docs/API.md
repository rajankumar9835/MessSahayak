# API reference

Base path `/api`. JSON in/out. Auth: httpOnly cookie `mess_session` (set by login). Roles: **O** = owner only, otherwise owner + staff.

Success: `{ "data": T, "meta"?: {...} }` · Error: `{ "error": { "code", "message", "fields"?, "details"? } }`
Common codes: 400 `VALIDATION_ERROR` (fields map) · 401 `UNAUTHENTICATED` · 403 `FORBIDDEN`/`BAD_ORIGIN` · 404 `NOT_FOUND` · 409 `DUPLICATE_STUDENT`, `VERSION_CONFLICT`, `INVOICE_FINALIZED`, `ALREADY_FINALIZED`, `ALREADY_REVERSED`, `PRICING_ORDER`, `PAYMENT_IN_PROGRESS` · 422 business rule (`UNMARKED_DAYS`, `OVERPAYMENT`, `FUTURE_DATE`, `DATE_OUT_OF_RANGE`, `ADJUSTMENT_TOO_LARGE`, `INVOICE_NOT_FINALIZED`, `NO_PRICING`) · 429 rate limited.
Money = integer paise. Dates = `YYYY-MM-DD`. Paged lists return `meta: { page, limit, total, totalPages }`.

| Method & path | Role | Notes |
|---|---|---|
| `GET /health`, `GET /api/health` | public | `{status, db, uptime}`; 503 if DB down |
| `POST /auth/login` `{email,password}` | public | sets cookie; returns user. 10 attempts/15 min |
| `POST /auth/logout` · `GET /auth/me` | — / auth | |
| `GET /dashboard/summary?date=` | auth | activeStudents, ateToday, notEatenToday, breakfast/lunch/dinnerCount, pendingToday, monthEstimatedBill, paymentsThisMonth, totalOutstanding |
| `GET /students?search&academicYear&status&page&limit&sort` | auth | search tokens (AND) match name/room/roll/code, partial, case-insensitive |
| `GET /students/:id` · `POST /students` · `PATCH /students/:id` | auth | 409 on duplicate roll no. or same active name+room |
| `PATCH /students/:id/status` `{status, leavingDate?}` | auth | deactivate sets leavingDate (default today); history kept |
| `GET /attendance/daily?date&search&academicYear&status&filter=all\|pending\|ate\|absent&meal&page&limit` | auth | rows `{student, attendance\|null}`; `meta.summary` = per-meal ate/absent/not_marked for everything matching search |
| `PUT /attendance/daily/:studentId/:date` `{breakfast?,lunch?,dinner?,notes?,version?}` | auth | only given meals change; `version` → 409 on conflict (current record in `error.details`) |
| `POST /attendance/bulk` `{date,meal,action:mark_all_ate\|mark_unmarked_ate\|clear,studentIds?,filters?}` | auth | one meal only; returns `{updated}` |
| `GET /attendance/student/:studentId?month&year` | auth | every calendar date: meals, `applicable`, `dailyStatus` (attended/absent/incomplete/not_recorded) + `totals` |
| `GET /attendance/monthly-summary?month&year&...` | auth | per-student meal counts, attended/absent/incomplete days |
| `GET/POST /extra-food`, `PATCH/DELETE /extra-food/:id` | auth | edits/deletes need `reason`; soft delete; blocked after month finalized |
| `GET /settings/pricing` | auth | settings + `currentPricing` + `history` |
| `PATCH /settings/pricing` | **O** | `{dailyRate?,missedDayRate?,effectiveFrom?,timezone?,track*?,dueDays?}` creates a new pricing version |
| `GET /billing/preview?month&year&studentId&search&academicYear&page&limit` | auth | computed rows (nothing saved); includes `unmarkedDates`, `lineItems`; `meta.totals` |
| `POST /billing/generate` `{month,year,studentIds?}` | **O** | idempotent; `{created, refreshedDrafts, unchangedDrafts, skippedFinalized}` |
| `GET /billing/invoices?month&year&status&search&studentId&page` · `GET /billing/invoices/:id` | auth | status incl. derived `overdue` |
| `POST /billing/invoices/:id/finalize` `{approveUnmarked?, exceptionNote?}` | **O** | recomputes, snapshots rates, freezes |
| `POST /billing/invoices/:id/adjustments` `{amount (signed), reason}` | **O** | audited; can't make total/balance negative |
| `GET /payments?studentId&invoiceId&from&to&status&page` | auth | |
| `POST /payments` `{studentId,invoiceId,amount,method,reference?,paymentDate,notes?,idempotencyKey}` | auth | 201 new, 200 replay (`meta.replayed`); `meta.invoiceBalanceDue/invoiceStatus` |
| `POST /payments/:id/reverse` `{reason}` | **O** | once only; restores balance |
| `GET /reports/monthly\|attendance\|outstanding?month&year&academicYear&room&studentId` | auth | rows + `meta.totals` (CSV is built client-side) |
| `GET /audit-logs?entityType&entityId&action&page` | **O** | |
