# CLAUDE.md — Flooring Estimator

Project memory for Claude Code sessions. Keep this file current when decisions change.

@AGENTS.md
(AGENTS.md is managed by Next.js — `next dev` rewrites its block. This is Next.js 16.x: check
`node_modules/next/dist/docs/` before relying on remembered Next.js APIs. `cacheComponents` and
`partialPrefetching` are enabled in `next.config.ts`.)

## Purpose
A web app for **non-technical construction managers**: photograph a room, get an estimate of how much
flooring is needed and what it will cost. Hardwood first; other flooring types later.

Estimates are for **budgeting**, but should be as accurate as possible. Show uncertainty honestly
(ranges + confidence) instead of false precision. Runs locally for now (no deployment yet).

**The product (decided 2026-11-29):** the consulting company (platform admins) signs up **flooring
companies**. Companies (logged in) manage their own catalog and prices, share a customer link
(`/c/<slug>`), and receive quote requests. **Customers** (no account) open the link, add rooms with
photos and optional wall measurements, get AI-measured sizes, see that company's flooring options with
total prices, pick one, and request a quote with their contact info. This replaces the Home Depot /
Rona catalog idea. See "Platform" below.

## Stack
- Next.js (App Router) + TypeScript, `src/` directory
- Tailwind CSS
- Zod (validation of config, AI output, user input)
- Vitest (unit tests, `npm test`)
- AI: Anthropic API. Start with **Claude Sonnet 5.5** (`claude-sonnet-5-5`); evaluate
  **Claude Haiku 5.5** (`claude-haiku-5-5`) later for cost. Use exact model ID strings, no date suffixes.
- AI is called **only from server-side code** (route handlers / server actions). `ANTHROPIC_API_KEY`
  lives in `.env.local` and must never reach the browser (no `NEXT_PUBLIC_` prefix, never import the
  AI module from a client component).

## Core rules
1. **The AI only returns room data as JSON** (dimensions, confidence, scale reference), validated with
   Zod. **All math is deterministic code in `src/lib/calc/`.** Never let the model do arithmetic,
   compute quantities, or guess prices.
2. The AI provider sits behind **one interface: `src/lib/ai/provider.ts`**, so it can be swapped.
3. **Prices come from each company's own catalog** (the `products` table), maintained in the company
   dashboard. **No scraping.** (The old hand-maintained `config/flooring-catalog.json` was removed in 6c.)
4. **Manual user input always overrides** defaults and AI guesses.
5. Config (`config/*.json`) is **validated with Zod at load** (`src/lib/branding.ts`); bad config throws
   a clear error.

## Domain decisions
- **Units:** imperial is the default (ft, in, sq ft); metric supported. Internally, calc works in feet /
  sq ft; convert at the edges.
- **Hardwood is sold by the box.** Primary outputs: sq ft needed (with waste), boxes, cost.
  Cost = whole boxes purchased × price per sq ft. Plank count is approximate/secondary (null when the
  product uses random lengths). **`sqftPerBox: null` = sold by the sq ft** (e.g. carpet): no boxes, cost
  = sq ft needed × price.
- **Waste** is a company setting (`companies.waste_pct`, default 10%); customers never see layout or
  waste options. (Calc still supports per-layout waste via `Settings`; the eval uses neutral constants.)
- **Uncertainty:** every dimension may be an exact number or a `{ low, high }` range. Calc returns
  low/high results. Phase 3 feeds AI uncertainty through this.
- **Rooms:** one or more rectangular sections summed (L-shapes = 2 sections), minus obstacle rectangles
  (islands, built-ins).
- **Precision:** keep full precision internally; round only in formatting helpers
  (`src/lib/format.ts`).

## AI room analysis (Phase 2)
- **Flow:** `analyzeRoomPhotos()` in `src/lib/ai/index.ts` = `preprocessImages()` → `RoomAnalyzer.analyzeRoom()`.
  Used by `POST /api/c/<slug>/analyze` (multipart: `images` 1–6, `roomName`, `knownMeasurement` JSON,
  `lensHints`; see `src/lib/server/analysis-form.ts`) and by
  `npm run analyze` (`scripts/analyze.ts` → `src/lib/ai/analyze-files.ts`, the base for the Phase 4 eval).
- **Images** (`src/lib/images/`): JPEG/PNG/WebP/HEIC, max 6, max 20MB each (checked before decoding).
  HEIC is decoded with `heic-decode` (sharp's prebuilt binaries can't decode HEVC). EXIF orientation is
  applied, then **all metadata is stripped** (GPS of customers' homes must never leave the server). Long
  edge ≤ 1568px, JPEG q85. The **only** metadata read is lens info (`FocalLengthIn35mmFilm`, fallback:
  explicit "ultra wide"/"telephoto" in `LensModel`; never the word "wide" alone, since iPhone main
  lenses report "dual wide camera").
- **Lens:** < 20mm-equiv = `ultra_wide` (0.5x), > 40mm = `telephoto`, else `standard`; no data =
  `unknown` (no warning). Ultra-wide distorts and exaggerates depth. Our code (not the model) adds a
  deterministic `ultra_wide_lens` issue; the lens is also given to the model in each "Photo N" label.
- **Schema v2** (`src/lib/ai/schema.ts`), all lengths in feet, every dimension `{ low, likely, high }`:
  - `usable`: false if no estimate is possible (then `sections` is empty and `issues` explain why).
  - `issues[] {code, message, photoIndex}`: photoIndex is 1-based or null. Our code adds `ultra_wide_lens`.
  - `roomType`: a guess, e.g. "bedroom". `existingFloor`: informational.
  - `shape`: the **main room only**: rectangle → exactly 1 `main` section, l_shape → 2, irregular → ≥ 1.
  - `sections[] {label, lengthFt, widthFt, knownMeasurementAppliedTo}`: `label` is `main` | `closet` |
    `other`. Closet/other sections come in addition to the shape's main sections. lengthFt is the longer
    side. `knownMeasurementAppliedTo` (`length` | `width` | null) says which main dimension the user's
    measurement matched; null on closet/other sections and when no measurement was given.
  - `obstacles[] {label, lengthFt, widthFt}`: permanent built-ins only, never furniture or rugs.
  - `scaleReferences[] {object, assumedSize, photoIndex}`, `confidence` (low/medium/high) +
    `confidenceReason` (one plain sentence), `notes` (≤ 3 tips; **never questions**, the user can't reply).
  - Our code adds `photos[]` (incl. lens) and `meta` (model, prompt version, the `knownMeasurement` the
    analysis was made with, tokens, estimated cost, duration, attempts). `toCalcRect()` maps onto calc input.
- **Retry rule:** retry the AI **only when output is unusable**: invalid structure / not JSON, a range
  with low > likely > high or non-positive values, or wrong main-section count for the shape
  (`validateModelOutput()`). **Anything code can normalize, code normalizes; never spend a second call on
  it** (`normalizeModelOutput()`): notes ending in "?" are dropped, > 3 notes truncated, out-of-range photo
  indexes → null, `knownMeasurementAppliedTo` on non-main sections cleared, an unusable result with no
  issue gets a generic one. A missing/wrong `knownMeasurementAppliedTo` or a known value the AI didn't
  copy exactly is NOT retried: the merge overwrites the value and falls back to larger/smaller.
- **Closet rule:** flooring normally goes into closets. The AI returns reach-in and walk-in closets that
  belong to the room as separate `closet` sections; their area is added. A known measurement (and the
  wall fields in the UI) is the **main room only, wall to wall, excluding closets**.
- **Prompt versioning:** `src/lib/ai/prompt.ts` keeps a registry, `PROMPTS`, with an ID (`v2`, `v3`, …)
  and a version string (`YYYY-MM-DD.N`) per entry. **Every change** to the system prompt, user-message
  wording or schema becomes a NEW registered version; never edit a registered prompt's text in place.
  Older versions stay runnable so the eval can compare them. `DEFAULT_PROMPT_ID` (currently `v3`) is
  what the app uses; `meta.promptId`/`promptVersion` record which one produced each result.
  v1 isn't registered (it used the pre-v2 schema).
- **Notes rules (v3):** neutral voice (no "I"); never questions; only suggest actions the app supports:
  add or retake a photo (corner view, doorway view, 1x lens) or measure the longer or shorter wall.
  Never suggest measuring closets, built-ins or anything there's no field for.
- **Anthropic call** (`src/lib/ai/anthropic.ts`): structured outputs via `output_config.format`
  (forced `tool_choice` returns 400 on Sonnet 5.5). Adaptive thinking (default; can't be disabled on
  Sonnet 5.5), `effort: "high"`. **No refusal fallbacks**: results always come from the requested
  model; a refusal is a friendly error. Unusable output → exactly one retry with the errors (see retry rule).
  SDK `maxRetries: 1` covers 429/529/5xx; timeout 180s. SDK pinned at 1.6.0 (sends the key as
  `Authorization: Bearer`). Prices for cost logs in `src/lib/ai/models.ts`; verify against the
  pricing page.
- **Errors:** `UserFacingError` (`src/lib/errors.ts`) has `userMessage` (safe for clients) and `message`
  (log detail). The route only ever returns `{ error: { code, message: userMessage } }`.
- **Tests never call the API:** `tests/setup.ts` removes the key and points the SDK at a closed port;
  tests inject fake clients / fake `fetch`.
- `tests/fixtures/rooms/` holds photos of real homes: **gitignored, never commit**.

## Merging AI + manual input (Phase 3, `src/lib/estimate/`)
**Evidence (2026-11-23, prompt v1, Sonnet 5.5, 2 photos of a test room, real 12.47 × 9.02 ft incl. closet):**
- no measurement → 11 × 9.5 likely
- told longest = 12.47 → width 9.0 likely (real 9.02)
- told shortest = 9.02 → length 12.0 likely (real 12.47)
- Rescaling the other dimension with the AI's proportions would have given 10.8 / 10.4: much worse.

**Rule: a single known wall is sent to the AI as a ruler (`knownMeasurement`) and the AI re-measures the
other dimension. NEVER rescale the other dimension proportionally in code.** Code only locks the measured
dimension to the exact value.

**Fields (UI):** "Longer wall" and "Shorter wall", both optional, in the user's units, measured wall to
wall excluding closets. Longer = the main room's longer floor dimension (`which: "longest"`), shorter =
the shorter one (`"shortest"`). A manual value is exact (low = likely = high).

**Decision table** (`buildEstimate()` in `merge.ts`; one test per row in `tests/estimate/merge.test.ts`):
| # | Walls | Analysis | Main room | Closets / obstacles | Confidence | AI call |
|---|---|---|---|---|---|---|
| 1 | none | none | `empty` | — | — | on Estimate (photos needed) |
| 2 | none | usable | AI ranges | AI | AI's | already made |
| 3 | one | none | `needs_photos` | — | — | on Estimate, with the wall as ruler |
| 4 | one | usable, made with this measurement | that dimension exact; other from the AI (re-measured with the ruler) | AI | AI's | none |
| 5 | one | usable, made without it / different value | locked immediately (free); other = AI's as-is; offer "Re-analyze with this measurement" | AI | AI's | only on Re-analyze |
| 6 | both | any or none | exact longer × shorter | AI's if an analysis exists (estimated); else none | `measured` | **never** |
| 7 | none/one | unusable | `unusable` + issues to fix | — | — | — |
| 8 | one | usable, L-shape/irregular | no lock (can't map one wall) + warning | AI | AI's | — |
| 9 | both | usable, L-shape/irregular | walls as a rectangle + `shape_conflict` warning | AI | `measured` | never |
- **Which dimension a wall locks:** the AI's `knownMeasurementAppliedTo`, if the analysis was made with
  this exact measurement and the value is on that dimension (within 5%); otherwise "Longer wall" →
  the larger-likely dimension, "Shorter wall" → the smaller (tie → length is longer).
- **Never silently swap:** if a lock contradicts its label (shorter wall > the other side's likely, or
  longer wall < it) → `measurement_inconsistent` warning; values stay as entered. Both walls entered
  reversed → `walls_reversed` warning.
- Closet and `other` sections add area; obstacles subtract. Warnings = lens issues, then AI issues,
  then merge warnings. Unusable analysis → no estimate, issues returned (ignored if both walls given).
- `decideAction()` / `createEstimateRunner()` in `run.ts`: both walls → calculate, **no provider call**;
  one in-flight call at a time (double submits share it).
- Calc ranges carry `likely` (`ResultRange`); headline numbers use likely, low/high logic unchanged.
  Display: headline cost to the cent; cost range in $10 steps rounded OUTWARD (low down, high up) so the
  headline is always inside it; "About 12½ × 9 ft" to the nearest half foot (metric 0.1 m).
- **Closets & built-ins (Phase 5, `AreaEdits`):** AI-detected closets / extra areas / built-ins can be
  edited (width × depth, exact → "measured"; the fields select their value on focus, so typing replaces it) or removed (kept in the list for undo), and closets can be
  added by hand. Edits are keyed `section:<i>` / `obstacle:<i>` into the analysis and are **cleared when
  the room is re-analyzed**; manual closets are kept. Both walls + manual closets = a fully measured
  estimate with no AI call (this closed the Phase 3 gap).

## Evaluation (Phase 4a, `eval/`)
- **Rule: every prompt change gets an eval run before it becomes the default.** Register the new prompt,
  run `npm run eval -- --dry-run …` to check the cost, run it for real, then change `DEFAULT_PROMPT_ID`
  only if the report supports it. Differences smaller than the run-to-run spread don't count.
- `eval/rooms.json`: one entry per test room: `photos` (≤ 6, paths from the repo root, usually in the
  gitignored `tests/fixtures/rooms/`), `truth` (`totalAreaSqft` required; optional `main {lengthFt,
  widthFt}`, `closets [{widthFt, depthFt}]`, `notes`), and `conditions` (`none` / a known `longest` or
  `shortest` wall, each `valid: true|false` with an `invalidReason`). Adding rooms needs no code changes.
- `npm run eval -- --prompt v2,v3 --model claude-sonnet-5-5,claude-haiku-5-5 --repeats 3 [--rooms …]
  [--conditions …] [--max-cost 1] [--dry-run]`. Runs are **sequential**. Before each run, if actual
  spend so far + the next run's expected cost would exceed `--max-cost` (default $1), it stops. A failed
  run is recorded, never a crash. `--dry-run` prints the matrix and estimated cost and makes no calls.
- Scored area = what the app shows: the analysis goes through the same merge (known wall locked,
  closets added, built-ins subtracted). Metrics per run: area likely/low/high, error %, truth inside
  low–high (coverage), range width %, per-dimension scores when the truth has `main`. Per group (room ×
  condition × prompt × model): mean error, spread (min–max, SD of likely area), coverage rate, mean width,
  cost, time, notes-rule flags (heuristic: first person, unsupported measurements, asking the user).
- Output: `eval/results/<timestamp>/results.json` + `report.md`. No images; safe to commit.
- Code: `eval/run-eval.ts` (entry), `eval/lib/` (`rooms.ts`, `metrics.ts`, `runner.ts`, `report.ts`,
  `notes.ts`, `cli.ts`). It reuses `analyzeFiles()` (`src/lib/ai/analyze-files.ts`), the same path as
  `npm run analyze`. Tests: `tests/eval/` (fake analyzer, no API).
- **Measurement protocol for a new test room** (a tape or laser, in feet):
  1. **Main room, wall to wall, WITHOUT closets:** the longer dimension and the shorter dimension.
  2. **Each closet separately:** width along the wall × depth.
  3. **Total area** that gets flooring = main + closets − permanent built-ins (islands, vanities).
  4. Note anything unusual (alcoves, angled walls) in `truth.notes`. Mark a condition `valid: false`
     with a reason if the measurement doesn't follow step 1 (e.g. the current room's 12.47 ft
     includes its closet).
  5. Photos: 2–6, with the 1x camera, corners and doorway views, saved in `tests/fixtures/rooms/`.

### Phase 4a findings (2026-11-23, 1 room, 3 repeats; `eval/results/2026-11-23T08-38-50-351Z/`)
- **A measured wall cut error from ~14% to ~2%** on the test room (Sonnet). This drives the UI: wall
  measurements come FIRST and are marked "Recommended".
- No-measurement estimates **overestimated in every run** (+8% to +33%). **Do NOT add a correction factor
  until there are 5–10 measured rooms**; one room can't separate bias from that room's quirks.
- Ranges are wide relative to actual error (width 30–60% of likely vs. error 1–28%; truth inside the range
  in 23/24 runs). **Don't tune range width until more rooms exist.**
- Run-to-run spread: SD ≈ 3.5 sq ft on average (max 7.4), well below the measurement effect.
- **v3 became the default** (Sonnet accuracy unchanged vs v2 within noise; v3 notes followed the rules,
  v2 broke them in 6/12 runs).
- **Haiku 5.5 rejected** for now: less accurate (+24–28% without a measurement vs ~14%), slower (~13s vs
  ~10s, more output tokens), though ~12× cheaper. Haiku v3 also counted bedroom-1's second door as a
  closet; it's actually a door to another room (bathroom), so that was an overcount.

## Customer flow (Phase 6c, 2026-11-29): `/c/<slug>`
Client feedback: simple, concise, clear; minimal text; detailed guidance behind a "Tips" button.
- **Page** (`src/app/c/[slug]/page.tsx`): company name + logo, "Powered by <appName>" footer
  (`config/branding.json`). Company + catalog are read on the server through the repo (customers have no
  table access). Unknown/inactive company → the not-found page; no visible products → "not available
  yet" + the company's contact info, no way to proceed. The flow itself is one client component
  (`src/components/customer/CustomerApp.tsx`) with hash routes (`#/`, `#/room/<id>`, `#/results`,
  `#/request`, `#/done`).
- **Your rooms** (no project step): one draft per company per browser; "Start over" with confirmation.
  Add room with name chips (Living room, Bedroom, Kitchen, Dining room, Hallway, Office, Basement,
  Other + text). Room screen: "Add photos (1–6)" (thumbnails with remove; camera or file picker;
  existing in-browser resize + lens hints), optional "Longer wall (length)" / "Shorter wall (width)"
  with one hint line, units toggle, a "Tips" sheet. **No closet/confidence/AI-notes UI there.**
- **Rules** (`src/lib/customer/flow.ts`, pure): a room is ready with photos or both walls. Room states:
  empty / measured (both walls: no AI call) / to_analyze / stale (photos or room-screen walls changed
  since the analysis: `inputsKey`) / analyzed / unusable (show the AI's issues as "What to fix";
  needs new photos). Results-screen adjustments are NOT inputs (no re-analysis).
- **Analyze**: one button, enabled when every room is ready; rooms needing it go one at a time to
  `POST /api/c/<slug>/analyze` with progress ("Measuring room 2 of 4…"); one wall is sent as the ruler.
  Signed analyses are stored with the draft. Rate limit / network / AI-down errors stop the loop with
  the server's message; other per-room errors are shown on that room and the loop continues (rooms that
  succeeded keep their result). A ref guard ignores double taps. A result is dropped if the room changed
  while it was being measured.
- **Results**: one line per room ("About 12½ × 9 ft · 112 sq ft" + measured/estimated); "Adjust"
  expands walls, closets & built-ins (existing `AreaItemsEditor`), details (confidence, scale, tips);
  adjustments are exact claims, recalculated instantly. Total floor area. "Choose your flooring": cards
  (image, name, type, size, "About $X" = material + installation, rounded to $10), sorted by total,
  type chips only with > 6 products; tapping shows the breakdown (material, installation, sq ft with
  waste, boxes if boxed, total, with ranges) and "Request a quote". One line: "Final price confirmed
  after measuring." The catalog is re-fetched from `GET /api/c/<slug>/catalog` on the results screen.
- **Display = server**: on-screen prices use the same `priceQuote()` with the company's waste %, and
  `quoteRooms(draft)` is exactly what's submitted (no prices). A unit test checks the saved totals equal
  the shown ones (`tests/customer/pricing-parity.test.ts`). The server remains the source of truth.
- **Request quote**: name, email and/or phone, optional message, required photo consent ("My photos will
  be shared with <Company> and deleted after 30 days.") when any room has photos, honeypot `website`.
  The `submissionId` is created once per draft (from the store's latest draft) and reused, so double
  taps/retries can't make two quotes. Then each room's photos upload with the token (overall progress;
  each room retried once; failures still lead to the confirmation, noting photos that didn't upload).
  `product_unavailable` → back to results with "choose another" and a fresh catalog.
- **Confirmation**: "Thanks, <Company> will contact you", summary AS SAVED by the server (the quote
  response now includes `summary`), "The price was updated…" if it differs from what was shown, the
  company's contact info, "Start a new estimate". The draft and stored photos are cleared on success.

### Browser storage rules (customer)
- **localStorage** `flooring-quote:<slug>`: the draft (rooms, walls, photo ids + lens hints, signed
  analyses with their `inputsKey`, adjustments, chosen product, `submissionId`, confirmation).
  Versioned (`DRAFT_VERSION`), parsed with Zod, never throws: corrupt → backed up to
  `flooring-quote:<slug>:backup:<ts>` and a fresh draft with a plain message; a newer version is never
  misread; bad rooms are skipped. Storage full/blocked → a message, the page keeps working in memory.
  (`src/lib/customer/draft.ts`, `draft-store.ts` = `useSyncExternalStore`, server snapshot null.)
- **IndexedDB** `flooring-quote` / `photos`, keys `<slug>/<photoId>`: the resized photos (bytes + type),
  so a reload or app switch keeps them. Cleared after a successful submit or "Start over". Quota or
  unavailable → a friendly message (`src/lib/customer/photo-store.ts`). **Read a blob's bytes BEFORE
  opening a transaction**: an IndexedDB transaction auto-commits at the first await with nothing pending
  (this bug silently lost photos; regression test in `tests/customer/photo-store.test.ts`).
- Only submitted quotes reach the server.

### Demo sample home
For the company whose slug equals `DEMO_COMPANY_SLUG` (env, default `demo-flooring`;
`demoCompanySlug()`), the empty rooms screen shows "Try with a sample home": `GET /api/c/<slug>/sample-home`
returns 3 fictional rooms (`src/lib/quote/sample-home.ts`) whose analyses the server signs for that
company; any other slug gets the 404 (nothing is signed). The fixture analyses carry
`meta.promptId = "sample-home"`; since that's inside the signed JSON it can't be forged, and the quote
handler stores `totals.sample = true` → an orange "Sample" badge in the inbox and a banner on the quote.

### Removed in 6c
The local-only app at `/` (projects/rooms UI, `src/components/app/*`, `src/lib/project/*`,
`EstimateResult`), `config/flooring-catalog.json`, `config/settings.json` and the config loader
(`src/lib/catalog.ts` → `src/lib/branding.ts`, branding only), and `POST /api/estimate` with its
tests (its validation/limit tests now target `/api/c/<slug>/analyze`). `/` is now a minimal page: the app
name, "Company login", and a link to the demo company's customer page. Kept and reused: calc, merge,
AI analysis, eval, `LengthInput`, `UnitsToggle`, `measurement-input`, `AreaItemsEditor` and the UI kit
(`src/components/common/`). The eval scores area with neutral constants (`eval/lib/scoring-config.ts`).

## Platform (Phase 6a: backend foundation, 2026-11-29)
Supabase (hosted dev project; no local Supabase, no Docker). Phase 6a = database, auth, storage, server
data layer, API routes, rate limits, scripts, tests. No company dashboard or customer UI yet; `/login`
and a placeholder `/company` page prove auth + isolation end to end.

### Decisions
- Companies receive quote requests: contact info, rooms, measurements, chosen flooring, photos.
- Products: material price per sq ft + optional installation price per sq ft; `sqft_per_box` optional
  (null = sold by the sq ft). **One flooring choice per quote** (per-room choice is a later feature).
- **Pricing** (`src/lib/quote/pricing.ts`, server-side only): each room's area comes from the existing
  merge; total area × (1 + company waste %) → boxes rounded up **once on the quote total** (or exact sq
  ft) × material price; **installation = floor area WITHOUT waste × install price**. Waste % is a company
  setting; customers never see layout or waste options.
- **Never trust the browser:** totals are recomputed at submission from the submitted rooms and the
  product row in the database. AI analyses are **HMAC-signed** by `/api/c/<slug>/analyze` (over the exact
  JSON, bound to the company); an edited or unsigned analysis is rejected. Typed wall measurements are
  the customer's own claims.
- **Snapshots:** a quote stores rooms (inputs, analysis, merged results), the product (incl. prices) and
  totals as JSON at submission. Later catalog changes never alter submitted quotes.
- **Photos:** stored only when a quote is submitted (with consent), EXIF/GPS-stripped and resized by the
  existing preprocessing, **auto-deleted after 30 days** (`photos_delete_after`, set by a DB trigger).
- Customers' in-progress rooms stay in their browser (localStorage); only submitted quotes reach the
  server. AI and hosting costs are on our API key for now; pricing comes after the demo.

### Data model (`supabase/migrations/`)
- `companies` (slug unique + URL-safe, name, logo_path, contact email/phone, `waste_pct` default 0.10,
  `daily_analysis_limit` default 50, active), `company_members` (user ↔ company, role owner/staff;
  **one company per user**), `platform_admins`, `products` (company, name, type
  hardwood/engineered/laminate/lvp/tile/carpet/other, size_label, sqft_per_box?, prices > 0, image,
  active, sort_order), `quote_requests` (status new/contacted/closed, `room_count` (generated), **photos_status**
  none/uploading/complete/incomplete, contact (≥ 1 method, DB check), message, rooms/product/totals
  JSON snapshots, `submission_id` unique for idempotency, consent timestamp required with photos,
  photos_delete_after), `quote_photos` (quote, room index, position, storage path, deleted_at; company
  id kept consistent with the quote by a composite FK), `analysis_log` (per-analysis cost per company;
  no IPs). Rate-limit counters live in the non-exposed `private` schema.
- **Migrations are append-only:** never edit one that has been pushed; fixes go in a new file. Workflow:
  `npm run db:push:dry` → review → `npm run db:push`. Don't change the schema in the dashboard.

### Row-level security (plain words)
- RLS on every table; grants revoked and re-granted per role in the same migration as the policies.
- **Anonymous (customers): no table access at all.** Everything customer-facing goes through our routes.
- **Company members** read their own company, members, products, quotes, photos and usage. Owners and
  staff manage products; members may change **only a quote's `status`** (column grant); **only owners**
  edit company settings, and only name/logo/contact/waste % (slug, limits, active are admin-only).
- **Platform admins** read everything; admin writes go through scripts (secret key).
- Policy helpers (`private.my_company_ids()`, `is_owner()`, `is_platform_admin()`) are security
  definer with an empty search_path, in the non-exposed `private` schema.
- Storage: `quote-photos` is **private**; members can read (and so create signed URLs for) only files
  under their company folder (`<company_id>/<quote_id>/<room>-<n>.jpg`); only our server writes.
  `public-assets` is public-read (logos, product images), members write only their own folder, no
  listing.

### Keys: which is used where
- **Publishable key** (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, browser-safe, RLS applies): the login
  flow and `/company`, as the logged-in user (`src/lib/supabase/server.ts`, cookies via `@supabase/ssr`).
- **Secret key** (`SUPABASE_SECRET_KEY`, bypasses RLS): only `src/lib/supabase/admin.ts` (marked
  `import "server-only"`, so a Client Component import fails `next build`; verified), the customer
  routes' data layer (`src/lib/server/repo.ts`), scripts and integration tests (`admin-core.ts`).
  `tests/server/secret-guard.test.ts` walks every `"use client"` file's imports to catch leaks.
- Use the new key types only (`sb_publishable_…` / `sb_secret_…`); legacy `anon`/`service_role` JWT
  keys are deprecated in early 2027.
- Auth: email + password, **invite-only** (signups off in the dashboard; `supabase/config.jsonc`
  mirrors it). Server code verifies sessions with `auth.getClaims()`, never `getSession()`.
  `src/proxy.ts` (Next 16's renamed middleware) refreshes sessions for `/login` and `/company` only.
  Pages that read the session call `await connection()` inside `<Suspense>` (Cache Components).

### Rate limits (`src/lib/rate-limit/`, counted atomically in Postgres)
- Analyses: **20 per IP per hour**, **per company per day** (`companies.daily_analysis_limit`, default
  50), **100 per day in total** (`RATE_LIMIT_GLOBAL_ANALYSES_PER_DAY`; our API key). Quotes: **5 per IP
  per hour**. (The old `/api/estimate` route was removed in 6c.)
- Fixed UTC windows. `consume_rate_limits()` is all-or-nothing (a request blocked by one bucket isn't
  counted in the others). Counted **before** the AI call; failed AI attempts still count (cost spent).
  Invalid uploads are rejected before counting. 429 + `Retry-After` + a plain message.
- IPs are stored only as salted hashes (first `x-forwarded-for` entry; **verify for the chosen host in
  the deployment phase**).

### Quote flow + photo retention
1. `POST /api/c/<slug>/quotes` (JSON) creates the quote and returns a short-lived upload token.
2. `POST /api/c/<slug>/quotes/<id>/photos`: **one room per request** (keeps requests under host body
   limits, ~4.5MB on Vercel), within **1 hour**. When all arrive → `photos_status = complete`.
3. Cleanup (`src/lib/server/cleanup.ts`): uploads unfinished after 1 hour → `incomplete` ("some photos
   missing"; the quote stays valid); photos past `photos_delete_after` → removed **through the Storage
   API** (never SQL) and marked `deleted_at`; old rate-limit rows purged. Runs via
   `npm run photos:cleanup` or `GET|POST /api/admin/cleanup-photos` with `Authorization: Bearer
   CRON_SECRET`. **Scheduling is not wired up yet: do it in the hosting phase** (e.g. daily cron).
- Honeypot field `website` on quote submission: filled → fake success, nothing stored.

### Testing
- `npm test` (unit): in-memory fake repo (`tests/helpers/fake-repo.ts`) + handlers; Supabase env points
  at a closed port. Never touches Supabase or Anthropic.
- `npm run test:integration` (`tests/integration/`): real dev project; refuses to run unless the URL
  matches `SUPABASE_DEV_PROJECT_REF`; creates `it-*` companies/users and sweeps them (also leftovers);
  uses its own rate-limit bucket prefix so tests never use up the real daily limits; fake analyzer.
- **Supabase free projects pause after a week of inactivity: wake the project before demos.**

## Company dashboard (Phase 6b, 2026-11-29)
Design principle (client): simple, clean, uncluttered; plain language, no jargon ("Hide from
customers", not "inactive"); laptop for the catalog, phone for quotes. ≥ 44px tap targets.
- **Routes** (`src/app/company/`, layout = header with company name + logo, logout, nav tabs with a
  New-quotes badge): `/company/quotes` (list + status filter) → `/company/quotes/[id]`;
  `/company/flooring` → `new` / `[id]`; `/company/settings`; `/company/link`. `/company` redirects to
  Quotes; login goes straight to `/company/quotes`. Public placeholder `/c/[slug]` ("coming soon" with
  name + logo; phase 6c replaces it).
- **All reads and writes use the logged-in user's session (RLS)**, never the secret key:
  `src/lib/dashboard/data.ts` functions take the user's Supabase client; server actions
  (`src/app/company/actions.ts`) re-validate every input with the same Zod rules as the forms
  (`src/lib/dashboard/forms.ts`, mirroring the DB constraints) and call `refresh()`. Only `/c/[slug]`
  reads via the server-side repo (customers have no table access). `getDashboard()`
  (`src/lib/dashboard/session.ts`) = per-request session + membership (React `cache`, `connection()`).
- **Flooring:** add/edit form with errors next to fields and an unsaved-changes guard
  (`useUnsavedGuard`: beforeunload + captured link clicks). Prices: dollars and cents only (never
  rounded silently). Reorder with up/down (renumbers 0..n-1 on each move; a delete can leave a gap,
  which the next move closes); one-tap hide/show; delete behind a confirmation ("quotes you already
  received keep their saved prices": quotes store snapshots). Owners and staff manage products; only
  owners edit company settings (staff see them read-only). Waste is entered as a percentage.
- **Image storage rules** (product images, logos): resized in the browser to ≤ 1200px, JPEG (WebP for
  logos with transparency), ≤ 5MB (the bucket also enforces 5MB + JPEG/PNG/WebP), uploaded **directly
  from the browser with the user's session** to `public-assets/<company_id>/products|logo/<random>.<ext>`
  (storage RLS: own folder only; random names so a replaced image is never served stale). The server
  refuses image paths outside the company's folder. When an image is replaced or its product deleted,
  the old file is removed (best effort, after the row is saved); a failed save discards the upload.
- **Quotes:** list shows customer, date, rooms (`room_count`, a generated column), total sq ft, flooring,
  total, status badge, photo status ("3 photos", "Some photos missing", "Photos deleted"). Detail: tap to
  call/email, rooms with measured/estimated badges and closets/built-ins, the flooring + prices as
  saved, all totals, photo deletion date, photos via **10-minute signed URLs created with the user's
  session**. Status (New/Contacted/Closed, both ways) is the only editable field; opening a quote
  doesn't change it. The badge counts New quotes.
- **Customer link:** URL from `NEXT_PUBLIC_SITE_URL` (set at deployment) or the current origin; copy
  (clipboard with a fallback for plain-http LAN pages), open, QR code (`qrcode`, PNG download).
- **Account:** change password (current password verified first; ≥ 10 characters).
- **Not found inside `<Suspense>`:** once a page streams, `notFound()` renders the not-found UI with a
  `noindex` tag but the HTTP status stays 200 (documented Next 16 behaviour).
- **Sample quotes** (`src/lib/quote/sample-quotes.ts`, written by `npm run seed:demo`): 4 clearly
  fictional quotes ("Sample: …" names, @example.com, 555 numbers) priced by the real pricing code from
  the demo catalog: New/Contacted/Closed, 1–3 rooms, measured and AI-estimated rooms, one "some photos
  missing". Photos are bundled illustrations (`scripts/admin/sample-photos/`, never real homes). Marked
  by fixed `submission_id`s (`SAMPLE_SUBMISSION_IDS`); each seed run deletes them (with their photo
  files) and recreates them. The demo catalog lives in `DEMO_PRODUCTS`.
- **Deferred:** email notifications for new quotes, a forgot-password flow, a platform admin panel,
  company-specific branding colours in the dashboard, deleting quotes.

## Phases
1. Scaffold + manual calculator + unit tests ✅
2. API route: room photos → Claude vision → validated JSON (dimensions, confidence, scale reference) ✅
3. Merge AI estimates with manual overrides; show ranges + confidence ✅
4. Accuracy eval against test photos with known dimensions: **4a done** (harness + prompt v3 + first
   run on 1 room; v3 is now the default). Next: 5–10 more test rooms measured with the protocol above.
5. Product UI: project → rooms flow, guided photo checklist, closets editor, demo, print ✅
6. Platform: **6a backend foundation ✅** (Supabase schema/RLS/storage, auth, customer API routes, rate
   limits, scripts, tests). **6b company dashboard ✅** (quotes inbox, flooring catalog, settings,
   customer link + QR, sample quotes). **6c customer flow ✅** (`/c/<slug>`: rooms, photos, analyze,
   prices, quote request, sample home; old local app removed).
7. **Deployment ← NEXT** (hosting, verify client IP header, schedule photo cleanup, production Supabase
   project, `NEXT_PUBLIC_SITE_URL`)

## Layout
- `config/branding.json` — app name / colour / logo (validated in `src/lib/branding.ts`)
- `supabase/` — `migrations/` (append-only), `config.jsonc` (local-only settings)
- `src/lib/calc/` — pure functions: `units.ts`, `range.ts`, `area.ts`, `flooring.ts`, `cost.ts`, `estimate.ts`
- `src/lib/format.ts` — display rounding; `src/lib/measurement-input.ts` — length/price form state
  (canonical value at full precision; text kept as typed; re-rendered only on unit switch or blur)
- `src/lib/estimate/` — `merge.ts` (decision table), `run.ts`, `api-client.ts` (browser: analyze with
  progress, JSON requests, per-room photo upload; friendly message for every error code)
- `src/lib/images/` — `preprocess.ts` (server: limits, HEIC, orientation, strip, resize), `lens.ts`,
  `exif-lite.ts` + `shrink-client.ts` (browser side)
- `src/lib/ai/` — `provider.ts` (interface), `anthropic.ts`, `schema.ts`, `analysis-schema.ts` (Zod for
  stored/submitted analyses), `prompt.ts`, `models.ts`, `index.ts`, `analyze-files.ts` (CLI / eval)
- `src/lib/customer/` — `draft.ts`, `draft-store.ts`, `flow.ts`, `photo-store.ts`, `pricing.ts`
- `src/lib/quote/` — `schema.ts`, `pricing.ts`, `sample-quotes.ts` (demo catalog + inbox samples),
  `sample-home.ts`
- `src/lib/dashboard/` — `data.ts` (session-client data layer), `forms.ts`, `display.ts`, `images.ts`,
  `qr.ts`, `links.ts`, `session.ts`
- `src/lib/server/` — `repo.ts`, `deps.ts`, `handlers/` (catalog, analyze, quotes, sample-home, cleanup),
  `analysis-form.ts`, `signing.ts`, `cleanup.ts`, `http.ts`
- `src/lib/supabase/` — `env.ts` (Zod env + `demoCompanySlug()`), `server.ts`, `admin.ts` /
  `admin-core.ts`, `browser.ts`, `proxy.ts`; `src/proxy.ts`
- `src/lib/rate-limit/`, `src/lib/storage-buckets.ts`, `src/lib/id.ts` (`newId`, `uuidV4`)
- `src/app/` — `/` (landing), `/login`, `/company/*` (dashboard + `actions.ts`), `/c/[slug]` (customer),
  `api/c/[slug]/{catalog,analyze,quotes,quotes/[id]/photos,sample-home}`, `api/admin/cleanup-photos`
- `src/components/` — `customer/` (the customer flow), `dashboard/`, `common/` (`ui.tsx`,
  `AreaItemsEditor.tsx`), `LengthInput.tsx`, `UnitsToggle.tsx`
- `scripts/analyze.ts` — CLI; `scripts/admin/` — company/user/admin/seed/cleanup scripts + `sample-photos/`
- `eval/` — evaluation harness (`npm run eval`), `rooms.json`, `results/<timestamp>/`
- `src/types/` — shared calc types
- `tests/` — Vitest unit tests (`calc/`, `images/`, `ai/`, `api/`, `estimate/`, `eval/`, `server/`,
  `quote/`, `dashboard/`, `customer/`); `tests/integration/` runs against the dev Supabase project

## Conventions
- Calc = small **pure** functions: no React, no I/O, no `Date.now()`.
- **Every calc change gets tests.** Run `npm test`, `npm run lint`, `npm run build` before calling work done.
- Validate at boundaries (config load, user input, AI output) with Zod; trust types inside.
- Don't invent real SKUs, URLs, or prices. Demo products are clearly fictional.
- The Supabase secret key is server-only (see "Keys"); every customer-facing input is Zod-validated in
  the route, and every route error is `{ error: { code, message } }` with a plain message (and a client
  message in `API_ERROR_MESSAGES`, enforced by a test).
- Inputs: never derive math from display text, and never rewrite an input's text while the user is
  typing. Tap targets ≥ 44px.
- Phone testing in dev relies on `allowedDevOrigins` in `next.config.ts` (LAN hosts are blocked by
  default in Next 16, and the page silently fails to hydrate).
