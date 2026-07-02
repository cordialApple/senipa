# Senipa

A prop-trading challenge platform built on binary prediction markets. Traders receive a simulated $10,000 account and must hit a profit target while staying within drawdown limits across a minimum number of trades to earn FUNDED status. Admins create and resolve markets; traders place YES/NO positions on each.

**Tech stack:** Next.js 15, React 19, TypeScript, Drizzle ORM, Neon Postgres, JWT auth (HS256), Vitest.

---

## Local setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy the example file and fill in your values:

```bash
cp .env.example .env
```

The only two required variables are `DATABASE_URL` and `JWT_SECRET`. See `.env.example` for all optional evaluation-config overrides and their defaults.

### 3. Run migrations

```bash
npm run db:migrate
```

This applies all Drizzle migrations in `db/migrations/` against the database pointed to by `DATABASE_URL`.

### 4. Seed the database

```bash
npm run db:seed
```

The seed script is idempotent — re-running it is safe. It creates:

- **1 admin user** (upserted by email)
- **5 active prediction markets** (skipped if a market with the same title already exists)

> **Dev-only seed credentials**
> Email: `admin@demo.com`
> Password: `admin123`
> Do not use these in production.

### 5. Start the dev server

```bash
npm run dev
```

The app runs at `http://localhost:3000`.

---

## Testing

Run the Vitest unit suite:

```bash
npm test
```

### CI pipeline (`.github/workflows/ci.yml`)

Two jobs run on every push:

| Job | Steps |
|-----|-------|
| `build` | `npm run lint` → `npx tsc --noEmit` → `npm test` → `npm run build` |
| `synthetic-data` | Spins up a Postgres 16 container, runs `db:migrate` + `db:seed`, then verifies via `psql` that exactly 1 admin and 5 active markets exist; re-seeds and confirms the count is still 5 (idempotency check). Uses `DB_DRIVER=pg`. |

---

## Deployment (Vercel)

### Required environment variables

Set these in your Vercel project settings:

| Variable | Notes |
|----------|-------|
| `DATABASE_URL` | Neon connection string (pooled endpoint recommended) |
| `JWT_SECRET` | Long random string; rotate to invalidate all sessions |
| `NEXT_PUBLIC_APP_URL` | Canonical URL of the deployment |

Evaluation-config variables (`EVAL_*`, `MAX_POSITION_PCT`) are optional — the app uses built-in defaults if they are not set.

### Apply migrations before going live

Drizzle migrations must be run against the production database before (or as part of) each deploy:

```bash
DATABASE_URL=<production-url> npm run db:migrate
```

### Database driver

The app uses the **Neon serverless driver** by default, which is correct for Vercel deployments. If you are connecting to a conventional Postgres instance (e.g. in CI or a self-hosted environment), set `DB_DRIVER=pg` — this applies to the seed script only; the runtime app always uses the Neon driver.

---

## Project structure

```
app/
  api/          # Next.js Route Handlers (REST endpoints)
  (pages)/      # App Router page components
lib/
  jwt.ts        # Token signing and verification
  config.ts     # Evaluation challenge config (reads EVAL_* env vars)
db/
  index.ts      # Drizzle client singleton (Neon serverless)
  schema.ts     # Table definitions
  seed.ts       # Idempotent seed script
  migrations/   # Drizzle-generated SQL migration files
middleware.ts   # Edge middleware (auth token validation)
drizzle.config.ts
```
