# MIC Learn

The learning and FFCS platform for Microsoft Innovations Club, VIT Chennai.
The product and architecture design is in [docs/PRODUCT_DESIGN.md](docs/PRODUCT_DESIGN.md).

**Stack:** Next.js 16 (App Router) · Neon Postgres · Drizzle ORM · Better Auth (Google) · Tailwind CSS 4 · Vitest + PGlite.

## Status: Milestone 1, "Doors & Directory"

- Google sign-in, limited to `@vitstudent.ac.in` **and** the MIC roster
- Roster: add one member, import from CSV (preview, then commit; safe to re-run), revoke or restore access (signs the member out immediately)
- Pillars and departments. Super Admin assigns each member's departments
- Roles: Super Admin, Leadership, Department Lead (per department), Board, Core
- FFCS cycles (draft → active → evaluating → closed → archived), enrollment, exemptions, evaluating department
- Append-only audit log of every change, with who made it and why
- Member home page (empty states until the weekly course arrives in Milestone 2)

## How permissions are enforced

Three layers, from the outside in:

1. **`src/proxy.ts`**: redirects signed-out visitors to `/sign-in`. This only improves the experience; it is not a security check.
2. **Data access layer (`src/server/dal/*`)**: every function checks the member's permissions before querying. Pages and components can't import the database at all; ESLint blocks it.
3. **Postgres row-level security (`drizzle/0001_security.sql`)**: each request runs in a transaction as the `app_user` role with `app.member_id` set. Members can only read their own rows. Department leads only see their department. Nobody can delete, edit the audit log, or grant themselves a role, even with raw SQL.

`tests/security.test.ts` checks all of this against a real Postgres (PGlite, in memory).

## Setup

### 1. Install

```bash
npm install
```

### 2. Neon database

Create a project at [neon.tech](https://neon.tech), copy the **pooled** connection string and put it in `.env.local` (see `.env.example`).

### 3. Google sign-in

In [Google Cloud Console](https://console.cloud.google.com/apis/credentials):

1. **OAuth consent screen**: User type *External*, then publish the app. *Testing* mode only allows listed test users.
2. **Credentials → Create OAuth client ID → Web application**
   - Authorized JavaScript origin: `http://localhost:3000` (plus your Vercel URL later)
   - Authorized redirect URI: `http://localhost:3000/api/auth/callback/google` (plus `https://<your-domain>/api/auth/callback/google`)
3. Put the client ID and secret in `.env.local`.

Then set `BETTER_AUTH_SECRET` (`openssl rand -base64 32`) and `BETTER_AUTH_URL`.

### 4. Migrate and create the first Super Admin

```bash
npm run db:migrate
```

```bash
npm run bootstrap -- your.name2024@vitstudent.ac.in "Your Name"
```

### 5. Run

```bash
npm run dev
```

Sign in with the account you bootstrapped. Then go to **Admin → Departments**, create the departments, and import the roster from **Admin → Members → Import CSV**.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server |
| `npm test` | Security and logic tests (in-memory Postgres; no Neon needed) |
| `npm run typecheck` | Generate route types and type-check |
| `npm run lint` | ESLint, including the "no database in pages" rule |
| `npm run db:generate` | Create a migration after changing `src/server/db/schema` |
| `npm run db:migrate` | Apply migrations to `DATABASE_URL` |
| `npm run bootstrap -- <email> "<name>"` | Make someone a Super Admin |

## Deploying to Vercel

1. Import the repo in Vercel. Add the Neon integration (it sets `DATABASE_URL` and can create a database branch per preview).
2. Add `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` (your production URL), `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
3. Run `npm run db:migrate` against production before the first deploy, and again whenever `drizzle/` changes.
