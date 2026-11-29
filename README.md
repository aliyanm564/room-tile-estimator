
# Flooring Estimator

A tool for construction managers to estimate how much flooring a room needs and what it will cost. Estimates are for budgeting. Create a project for each house, add its rooms one by one, measure the
walls and/or take photos, and get the square footage, boxes and cost per room plus a house total you
can print or save as PDF. Projects are saved in the browser. See [CLAUDE.md](CLAUDE.md) for the roadmap
and design decisions.

**Where it's heading:** a platform where flooring companies manage their own catalog and prices, share
a customer link, and receive quote requests. Customers add rooms with photos, get AI-measured sizes,
pick a flooring option and request a quote. The **backend for this is in place** (Supabase database,
login, storage, API routes, rate limits; see [Supabase setup](#supabase-setup)); the company dashboard
and the customer screens come next. The app at `/` still works as before. **The company dashboard is
in place** at `/login` → `/company` (quotes inbox, flooring catalog and prices, settings, customer link
with QR code); see [Demo company login](#demo-company-login).

## How the estimate works

Each room has two optional wall fields, **Longer wall (length)** and **Shorter wall (width)**, in feet
+ inches or metres. Measure **wall to wall, not including closets** (closets are listed separately,
because flooring normally goes into closets).

| You enter | What happens | Costs an AI call? |
|---|---|---|
| Both walls | The estimate appears instantly from your measurements. No photos needed. | **No** |
| One wall + photos | The photos are analyzed with your wall as a "ruler"; the AI re-measures the other wall. Your wall is used exactly. | Yes, one |
| Photos only | The AI estimates both walls from reference objects (doors, outlets, furniture). | Yes, one |
| One wall, no photos | Add photos (or the second wall). | — |

- After a result, editing a wall updates everything instantly, **without** a new AI call. If you add a
  wall measurement after a photo-only result, it's applied right away, and a **Re-analyze with this
  measurement** button lets the AI re-measure the other wall with it (one more call; usually more
  accurate than the first guess).
- Each dimension is marked **measured** or **estimated**. Estimated values show a range; the cost shows
  the likely amount plus a rounded range.
- One measured wall makes photo estimates much more accurate. Both walls make them exact.
- **Closets and built-ins:** closets and built-ins (islands, vanities) found in the photos are listed on
  the room screen. Edit a size (it becomes exact, "measured"), remove one, or **Add closet** yourself.
  Both walls + your closets give a fully measured estimate with no photos at all.
- Photos are shrunk in the browser before upload when possible, and are **never saved**: after a reload,
  a room keeps its analysis and result, but you'll need to re-add photos to re-analyze.

## Setup

Requires Node.js 20.12+ (developed on Node 26).

```bash
npm install
cp .env.example .env.local
```

### Anthropic API key (for photo analysis)

1. Create a key at [console.anthropic.com](https://console.anthropic.com) → **API Keys**.
2. Put it in `.env.local`: `ANTHROPIC_API_KEY=sk-ant-...`. That file is gitignored and the key is only
   used on the server; it never reaches the browser.
3. **Set a monthly spend limit** in the Console (**Settings → Limits**) so a bug or a loop can't run up
   a bill. Each analysis costs roughly a few cents (the exact estimate is printed after each run).
4. Restart `npm run dev` after editing `.env.local`.

Optional: `ANTHROPIC_MODEL=claude-haiku-5-5` in `.env.local` switches the default model (default is
`claude-sonnet-5-5`).

The manual calculator works without a key. `npm test` never uses the key or calls the API.
Photo analysis (`/api/estimate`) also needs the Supabase variables below, because it's rate-limited.

## Supabase setup

The database, logins and photo storage run on a hosted Supabase project (no local Supabase, no Docker).

### 1. Environment variables (`.env.local`)

| Variable | Browser? | Where to get it |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | safe | Dashboard → Project Settings → Data API (or **Connect**): `https://<ref>.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | safe | Project Settings → API Keys → Publishable key (`sb_publishable_…`) |
| `SUPABASE_SECRET_KEY` | **never** | API Keys → Secret keys (`sb_secret_…`). Bypasses all access rules. |
| `ANTHROPIC_API_KEY` | **never** | see above |
| `CRON_SECRET` | **never** | `openssl rand -hex 32` |
| `APP_SIGNING_SECRET` | **never** | `openssl rand -hex 32` |
| `SUPABASE_DEV_PROJECT_REF` | — | your dev project's ref (integration tests only) |
| `RATE_LIMIT_*` | — | optional, see [.env.example](.env.example) |

Only `NEXT_PUBLIC_*` values are sent to the browser. Never give a secret a `NEXT_PUBLIC_` name. Use the
new-style keys (`sb_publishable_…`, `sb_secret_…`); long keys starting with `eyJ` are the legacy ones,
which Supabase is retiring in 2027.

### 2. Dashboard settings
- **Authentication → Sign In / Providers → "Allow new users to sign up": off.** Accounts are invite-only
  (created with `npm run user:create`). `supabase/config.jsonc` mirrors this, but only affects local dev.

### 3. Migrations (Supabase CLI, installed as a dev dependency)

```bash
npx supabase login                          # once; opens the browser
npx supabase link --project-ref <ref>       # once; asks for the database password (kept in the keychain)
npm run db:push:dry                         # show which migrations would run
npm run db:push                             # apply them (asks to confirm)
npx supabase migration list --remote        # what's applied
npm run db:types                            # optional: regenerate src/types/database.ts
```

Migrations live in `supabase/migrations/`. **Never edit a migration that has been pushed;** add a new
one (`npx supabase migration new <name>`). Don't change the schema in the dashboard either: `db push`
then fails with history errors.

### 4. Create companies and users

```bash
npm run seed:demo -- --owner-email you@example.com   # "Demo Flooring Co." + 6 fictional products; safe to re-run
npm run company:create -- --name "Acme Floors" --slug acme-floors [--waste 0.12] [--daily-limit 50] [--email …] [--phone …]
npm run user:create -- --email owner@acme.example --company acme-floors [--role owner|staff]
npm run admin:grant -- --email you@consulting.example   # read access to every company
npm run photos:cleanup                                 # delete quote photos older than 30 days (also runs from a protected route)
```

New users get a generated password, printed **once**; send it securely. Company users log in at
`/login`.

### Demo company login

1. `npm run seed:demo -- --owner-email you@example.com` creates **Demo Flooring Co.** with 6 fictional
   products and 4 fictional **sample quotes** (with placeholder "SAMPLE PHOTO" illustrations), and
   prints a password for a new user (an existing user keeps theirs).
2. `npm run build && npm start` (or `npm run dev`), open `/login`, and sign in.
3. The dashboard has four sections:
   - **Quotes**: the inbox. Tap a quote for contact details, rooms, prices and photos; set it to
     New, Contacted or Closed.
   - **Flooring**: the catalog customers choose from (add, edit, hide, reorder, delete, images).
   - **Settings**: company details, logo and waste % (owners only), and your password.
   - **Customer link**: the link and QR code to share. The customer page itself is "coming soon".
4. To try staff permissions: `npm run user:create -- --email staff@example.com --company demo-flooring --role staff`.

**Re-seed / reset the sample data:** run `npm run seed:demo` again. It's safe to repeat: it restores
the demo company details and the 6 products (by name), and **deletes and recreates the 4 sample
quotes and their photos**, so status changes are undone. Products you added yourself stay. Sample
photos are deleted by the 30-day cleanup like any other quote photos; re-seeding brings them back.
Forgot the demo password? Reset it in the Supabase dashboard (Authentication → Users); there's no
forgot-password flow yet.

**Before a demo:** free Supabase projects pause after a week without activity. Open the dashboard (or
run `npm run test:integration`) a little before the demo to wake it up.

### 5. Integration tests

```bash
npm run test:integration
```

Runs against the dev project in `.env.local` and **refuses to run** unless the URL matches
`SUPABASE_DEV_PROJECT_REF`. It creates throwaway companies and users (prefixed `it-`), deletes them
afterwards (including leftovers from crashed runs), and never calls the Anthropic API. It checks
company data isolation, that anonymous clients can't read tables, server-side quote totals, product
checks, rate limits and photo cleanup.

## Run

```bash
npm run dev      # http://localhost:3000
npm test         # unit tests (Vitest), never calls the Anthropic API or Supabase
npm run test:integration   # against the dev Supabase project (see above)
npm run lint     # ESLint
npm run build    # production build
```

### Testing on your phone

1. Put the phone on the same Wi-Fi as your Mac.
2. Run `npm run dev -- -H 0.0.0.0 -p 3000`.
3. Find your Mac's IP with `ipconfig getifaddr en0` and open `http://<that IP>:3000` on the phone.

Next.js blocks its dev-server resources for hosts other than `localhost`. If it does, the page
loads but nothing responds to taps. `next.config.ts` allows the usual home/office ranges
(`192.168.*.*`, `10.*.*.*`) and `*.local` names through `allowedDevOrigins`. If your network uses
something else (e.g. `172.16.x.x`), add it there and **restart the dev server**. The terminal shows a
"Blocked cross-origin request" warning naming the host to add.

A production build skips this check: `npm run build && npm start -- -H 0.0.0.0`.

### Analyze room photos from the command line

Calls the real API, so it costs money.

```bash
npm run analyze -- photo1.heic photo2.jpg
npm run analyze -- photo1.heic photo2.jpg --known 14 --which longest   # a wall you measured, in feet
npm run analyze -- photo1.heic --room "Main bedroom" --model claude-haiku-5-5
npm run analyze -- photo1.heic --json    # JSON only, for scripts
npm run analyze -- --help
```

It prints the JSON result (dimensions in feet as low / likely / high, issues, confidence, each photo's
lens) followed by token usage and estimated cost. Each section is labelled `main` (the room), `closet`
or `other`; `--known` is the main room only, wall to wall, excluding closets (`--which longest` or
`shortest`). With `--json`, stdout is only the JSON; log lines go to stderr. Accepts JPEG, PNG, WebP and iPhone HEIC; up to 6
photos, 20MB each. Location data (GPS) and all other metadata are removed before anything is sent.

**Use the 1x camera.** Photos taken with the 0.5x ultra-wide lens make rooms look bigger; the result
flags them with an `ultra_wide_lens` issue.

Keep real customer photos in `tests/fixtures/rooms/`. That folder is gitignored and must never be
committed.

`--prompt v2|v3` picks a registered prompt version (default: `v2`).

### API

Errors are always `{ "error": { "code", "message" } }` with a plain-language message.

- `POST /api/estimate` (the app at `/`), `multipart/form-data`: `images` (1–6 files), optional
  `roomName`, optional `knownMeasurement` as JSON (`{"valueFt": 14, "which": "longest"}`, where `which`
  is `longest`, `shortest` or `unknown`). Returns the same JSON as the CLI. Rate-limited per IP per hour
  and in total per day (429 with `Retry-After`).
- `GET /api/c/<slug>/catalog`: a company's name, logo, contact, waste % and active products with
  prices. Unknown or inactive company → 404.
- `POST /api/c/<slug>/analyze`: like `/api/estimate`, plus a per-company daily limit. Returns
  `{ analysis, analysisToken }`; the token is sent back with the quote so the measurements can't be
  edited in the browser.
- `POST /api/c/<slug>/quotes` (JSON): contact details, photo consent, rooms, product. Totals are
  recalculated on the server from current prices and saved as a snapshot. Returns an upload token.
- `POST /api/c/<slug>/quotes/<id>/photos`: one room's photos per request, within 1 hour.
- `GET|POST /api/admin/cleanup-photos` with `Authorization: Bearer <CRON_SECRET>`.

The company dashboard doesn't use these routes: it reads and writes with the logged-in user's own
session (server actions + row-level security).

## Rebranding for a client

Edit [`config/branding.json`](config/branding.json); no code changes:

```json
{
  "appName": "Acme Floor Planner",
  "tagline": "Flooring budgets in minutes",
  "primaryColor": "#1d4ed8",
  "logoPath": "/acme-logo.svg"
}
```

- `primaryColor` is a hex colour for buttons and accents; text on it switches to black or white
  automatically.
- `logoPath` is a file you put in a `public/` folder at the project root (create it if needed), or
  `null` for no logo.
- The file is checked at startup; a typo gives a clear error naming the field. Restart `npm run dev`
  after editing.

## Resetting local data

Projects live in this browser's local storage (key `flooring-estimator`), separately on each device
and browser.
- **In the app:** on the Projects screen, **Delete all saved data** (asks to confirm).
- **By hand:** browser DevTools → Application → Local Storage → delete `flooring-estimator`.
- If saved data is ever unreadable, the app starts fresh, shows a message, and keeps a copy under
  `flooring-estimator:backup:<date>`.

## Project layout

```
config/              catalog, settings, branding (hand-edited JSON)
src/lib/calc/        all estimate math (pure functions, fully tested)
src/lib/catalog.ts   loads + validates config
src/lib/format.ts    display rounding/formatting
src/lib/images/      photo preprocessing (HEIC, rotation, metadata stripping, resizing, lens detection)
src/lib/ai/          photo analysis: provider interface, Anthropic implementation, prompt, schema
src/lib/estimate/    merging AI + measurements, API client
src/lib/project/     projects/rooms model, browser storage, sample project
src/lib/supabase/    Supabase clients (browser-safe, logged-in user, secret-key admin) + env checks
src/lib/server/      server data layer, route handlers, signing, photo cleanup
src/lib/quote/       quote schemas + server-side pricing
src/lib/rate-limit/  rate-limit rules (counted in Postgres)
supabase/migrations/ database schema, access rules (RLS), storage buckets
src/components/      UI (screens in src/components/app/)
src/app/             Next.js pages (/, /login, /company/*, /c/<slug>) + API routes
src/lib/dashboard/   company dashboard: data layer (user's session), forms, display, images, QR
src/proxy.ts         refreshes login sessions for /login and /company
src/types/           shared types
scripts/analyze.ts   command-line photo analysis
scripts/admin/       company/user/admin/seed/cleanup scripts
eval/                accuracy evaluation harness
tests/               Vitest tests (never call the real API); tests/integration/ runs against Supabase
```
