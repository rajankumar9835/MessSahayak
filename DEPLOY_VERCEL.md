# Deploy: GitHub + Vercel (two Vercel projects, one domain for the browser)

Why this layout: if the web page and the API sit on two different `*.vercel.app` addresses, browsers (especially Safari/iPhone) block the login cookie.
So the frontend project **proxies `/api/*` to the backend project**. The browser only ever talks to the frontend address, and the cookie is first-party.

## 1. GitHub
- Push the whole folder (`backend/`, `frontend/`, `.github/`). `.gitignore` already keeps `.env` files and `node_modules` out. **Never commit a real `.env`.**

## 2. Database (MongoDB Atlas)
- Create a cluster + a database user with a strong password. Network Access: allow `0.0.0.0/0` (Vercel has no fixed IPs).
- On your computer, in `backend/`: copy `.env.example` to `.env`, put the Atlas `MONGODB_URI`, a long random `JWT_SECRET`, your `SEED_ADMIN_*`, then run:
  `npm install && npm run sync-indexes && npm run seed`   (add `npm run migrate:tenancy` first only if you have older single-mess data)

## 3. Backend project (Vercel -> Add New Project -> same repo, Root Directory `backend`)
Environment variables: `MONGODB_URI`, `JWT_SECRET`, `NODE_ENV=production`, `SESSION_HOURS=8760`, `MESS_TIMEZONE=Asia/Kolkata`,
`COOKIE_SAMESITE=lax`, `CORS_ORIGINS=https://<your-frontend>.vercel.app` (or your own domain).
Check `https://<backend>.vercel.app/health` -> `{"status":"ok","db":"up"}`.

## 4. Frontend project (Root Directory `frontend`, Framework Vite)
- Edit `frontend/vercel.json`: replace `https://YOUR-BACKEND.vercel.app` with the real backend address, commit, push.
- Environment variables: `VITE_USE_MOCK=false` and `VITE_API_URL=` (set it to an **empty** value so the app calls `/api` on its own address). Do not set any `VITE_DEMO_*`.

## 5. After deploying
- Open the frontend address -> Admin tab -> log in with your admin -> create owners.
- Android app: see `ANDROID.md` (it needs the frontend address as `API_URL`).

## Know before you rely on it
- Vercel's free "Hobby" plan is for non-commercial use. Running this for paying mess owners needs a paid plan (or another host such as Render/Railway/VPS).
- The first request after idle takes ~1-2 s (cold start). Login rate limits are per server instance, so they are softer on serverless.
- Not tested here: no internet in my environment. The first deploy may need small fixes; paste the Vercel build/runtime log to me.
