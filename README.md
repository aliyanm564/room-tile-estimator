# Flooring Estimator

A platform for flooring companies. Each company manages its own flooring catalog and prices in a
dashboard and shares a customer link. Customers open the link, add their rooms with photos and/or wall
measurements, get the sizes measured by AI, see the company's flooring options with total prices, and
send a quote request. See [CLAUDE.md](CLAUDE.md) for the design decisions and roadmap.

- `/` — landing page: **Company login** and a link to the demo company's customer page.
- `/c/<slug>` — the customer flow (no account). See [Run the customer flow](#run-the-customer-flow-locally).
- `/login` → `/company` — the company dashboard. See [Demo company login](#demo-company-login).

## How the estimate works (customer page)

Each room needs **photos or both walls**. Walls ("Longer wall (length)", "Shorter wall (width)") are
optional and measured **wall to wall, not including closets** (closets are added separately).

| The customer enters | What happens | AI call? |
|---|---|---|
| Both walls | Sized instantly from the measurements. | **No** |
| One wall + photos | The photos are analyzed with the wall as a "ruler"; the AI measures the other wall. | Yes, one |
| Photos only | The AI estimates both walls from reference objects (doors, outlets, furniture). | Yes, one |

- **Analyze** measures the rooms that need it, one at a time. Changing a room's photos or walls marks it
  for re-measuring. If the AI can't use the photos, the room shows what to fix.
- On the results screen each room shows its size with a **measured** or **estimated** tag. **Adjust**
  lets the customer correct walls and closets; that recalculates instantly with no AI call.
- Each flooring option shows "About $X" for the whole home (material plus installation, if the company
  offers it). Tapping one shows the breakdown with ranges. The company's waste % is included.
- The server recalculates every price when the quote is sent; the browser never sends prices.
- Rooms, measurements and photos stay in the customer's browser (photos in IndexedDB) until they send
  the request; then they're cleared. Photos are kept by the company for 30 days, with the customer's
  consent.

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

`npm test` never uses the key or calls the API. Both-walls rooms work without a key; photo rooms need it.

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

## Run the customer flow locally

1. Supabase set up and seeded (above): `npm run seed:demo`.
2. `npm run dev` (or `npm run build && npm start`), open **http://localhost:3000/c/demo-flooring**.
3. **Add room** → pick a name → add photos and/or walls → **Done**. Repeat for more rooms.
4. **Analyze** (photo rooms call the AI: a few cents each, on your API key, rate-limited) → choose a
   flooring → **Request a quote** → the confirmation. The quote appears in the dashboard inbox.

**Demo without photos or AI costs:** on the demo company's page (slug in `DEMO_COMPANY_SLUG`, default
`demo-flooring`), tap **Try with a sample home** while the room list is empty. It loads 3 fictional
rooms already measured, so you can go straight to prices and send a quote. Those quotes are marked
**Sample** in the company's inbox.

**On a phone:** see [Testing on your phone](#testing-on-your-phone), then open `http://<Mac IP>:3000/c/demo-flooring`.
Photos taken with the 0.5x camera make rooms look bigger; the Tips button explains how to take them.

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

- `GET /api/c/<slug>/catalog`: a company's name, logo, contact, waste % and active products with
  prices. Unknown or inactive company → 404.
- `POST /api/c/<slug>/analyze`, `multipart/form-data`: `images` (1–6 files), optional `roomName`,
  optional `knownMeasurement` as JSON (`{"valueFt": 14, "which": "longest"}`), optional `lensHints`.
  Rate-limited per IP per hour, per company per day and in total per day (429 with `Retry-After`).
  Returns `{ analysis, analysisToken }`; the token is sent back with the quote so the measurements
  can't be edited in the browser.
- `GET /api/c/<slug>/sample-home`: the demo company's sample rooms (signed); 404 for any other company.
- `POST /api/c/<slug>/quotes` (JSON): contact details, photo consent, rooms, product. Totals are
  recalculated on the server from current prices and saved as a snapshot. Returns the saved `summary`
  and an upload token.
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

## Resetting a customer's draft

A customer's rooms are kept per company in that browser: localStorage key `flooring-quote:<slug>` and
the IndexedDB database `flooring-quote` (photos).
- **On the page:** **Start over** on the rooms screen (asks to confirm). Sending a request also clears it.
- **By hand:** browser DevTools → Application → Local Storage / IndexedDB.
- If saved data is ever unreadable, the page starts fresh with a short message and keeps a copy under
  `flooring-quote:<slug>:backup:<time>`.

## Project layout

```
config/branding.json   app name, colour, logo (validated in src/lib/branding.ts)
src/lib/calc/          all estimate math (pure functions, fully tested)
src/lib/format.ts      display rounding/formatting
src/lib/images/        photo preprocessing (server) + in-browser shrinking and lens hints
src/lib/ai/            photo analysis: provider interface, Anthropic implementation, prompt, schemas
src/lib/estimate/      merging AI + measurements, browser API client
src/lib/customer/      customer flow: draft storage, rules, photo store (IndexedDB), on-screen pricing
src/lib/quote/         quote schemas, server-side pricing, demo catalog, sample quotes, sample home
src/lib/dashboard/     company dashboard: data layer (user's session), forms, display, images, QR
src/lib/supabase/      Supabase clients (browser, logged-in user, secret-key admin) + env checks
src/lib/server/        server data layer, route handlers, signing, photo cleanup
src/lib/rate-limit/    rate-limit rules (counted in Postgres)
supabase/migrations/   database schema, access rules (RLS), storage buckets
src/components/        customer/ (customer flow), dashboard/, common/ (UI kit, closets editor)
src/app/               pages (/, /login, /company/*, /c/<slug>) + API routes (/api/c/<slug>/*)
src/proxy.ts           refreshes login sessions for /login and /company
src/types/             shared calc types
scripts/analyze.ts     command-line photo analysis
scripts/admin/         company/user/admin/seed/cleanup scripts (+ sample-photos/)
eval/                  accuracy evaluation harness (npm run eval; --dry-run makes no API calls)
tests/                 Vitest unit tests; tests/integration/ runs against the dev Supabase project
```
