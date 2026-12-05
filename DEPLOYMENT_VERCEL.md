# Deploying KamKaz to Vercel (Free Hobby Plan)

This guide covers deploying **KamKaz** (Next.js 16 + `--webpack` + Prisma + PostgreSQL) to the **Vercel Free Hobby Plan** using a serverless PostgreSQL database from the Vercel Marketplace (**Neon** or **Prisma Postgres**).

---

## 1. Environment Variables Required on Vercel

In **Vercel Project Settings -> Environment Variables**, configure:

| Variable | Required | Example / Notes |
| --- | --- | --- |
| `DATABASE_URL` | Yes | Pooled PostgreSQL connection string from **Neon** or **Prisma Postgres** (include `?sslmode=require`). |
| `JWT_SECRET` | Yes | Strong random secret (at least 32 chars). Generate locally via `openssl rand -base64 32`. Required in production. |
| `NEXT_PUBLIC_DEMO_MODE` | Optional | Set `"true"` to enable the one-click role sign-in & demo switcher UI and `/api/auth/demo-switch` in production; set `"false"` (or omit) to restrict login strictly to email + password. |

> **Local PostgreSQL 16 Compatibility:** Locally, `.env` continues working seamlessly with a single `DATABASE_URL="postgresql://postgres:postgres@localhost:5432/pulsecapacity?schema=public"`. `.gitignore` ignores `.env*` secrets while tracking `.env.example`.

---

## 2. Create & Connect a Serverless Postgres Database

1. Open your Vercel dashboard -> **Storage** -> **Marketplace Database Providers**.
2. Provision either **Prisma Postgres** or **Neon** on their free tier.
3. Attach the database to your Vercel project so `DATABASE_URL` is automatically injected (both Preview and Production).

---

## 3. Run Prisma Migrations & Initial Seed Against Production DB

From your local terminal (or CI/CD step) using the production `DATABASE_URL` from Vercel:

```bash
# Deploy committed Prisma migrations cleanly
DATABASE_URL="postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require" npm run db:deploy

# Seed the initial 4-Centre PW-IOI hierarchy, roles, and skills (53 users, 25 org units, 9 skills, 0 tasks)
DATABASE_URL="postgresql://USER:PASSWORD@HOST/DATABASE?sslmode=require" npm run db:seed
```

Default seeded password across accounts: `Password123!` (update or rotate passwords before external rollout).

---

## 4. Deploy to Vercel

### Option A: Git Push (Recommended)
1. Stage and commit your code cleanly on `main`:
   ```bash
   git add -A
   git commit -m "Prepare KamKaz for Vercel production deployment"
   ```
2. Push to GitHub / GitLab / Bitbucket and import the repository in **Vercel -> Add New Project**.
3. Keep Vercel default Node.js build settings (they align with `package.json`):
   - **Install Command:** `npm install` (runs `"postinstall": "prisma generate"`)
   - **Build Command:** `npm run build` (runs `prisma generate && next build --webpack`)
   - **Output Directory:** `.next`

### Option B: Vercel CLI
If `vercel` is not installed yet (`npm i -g vercel`):
```bash
vercel login
vercel link
vercel env pull .env.production.local
vercel --prod
```

---

## 5. Post-Deploy Smoke Check

Verify the live deployment health endpoint returns `200 OK`:
```
GET https://<your-app>.vercel.app/api/health
```
Expected response:
```json
{
  "app": "KamKaz",
  "status": "ok",
  "database": "connected",
  "schemaReady": true
}
```
Then visit `/login` to verify the **KamKaz** sign-in portal, role dashboards, `/org`, `/tasks`, `/smart-task`, and `/reports`.
