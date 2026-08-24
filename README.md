# VizForce Meter OCR — Backend

NestJS + PostgreSQL (TypeORM) backend for the VizForce offline-first meter-OCR
pipeline. It is the **central system of record**: it ingests batched read records
+ image pairs synced from CT47 devices, stores them as immutable audit rows,
serves dashboard queries, and exports CSV over a date range.

Devices never talk to the backend during a read — only at sync time.

## Stack

- **NestJS 10** (Express platform)
- **PostgreSQL** via **TypeORM 0.3**
- **multer** (multipart) + **adm-zip** (image-pair zip)
- Image storage behind a **`StorageService` abstraction** — `local` (dev) and
  **`s3`** (prod) drivers, selected by `STORAGE_DRIVER`
- **helmet** (security headers) + **@nestjs/throttler** (rate limiting) +
  **@nestjs/terminus** (health check) + **Joi** (env validation at boot)
- **@nestjs/swagger** — interactive OpenAPI docs at `GET /api/docs`
- **Server-rendered admin dashboard** — NestJS's native MVC pattern
  (`@nestjs/platform-express` + Handlebars via the `hbs` view engine). No
  separate frontend framework, no build pipeline — Nest controllers render
  HTML directly, reusing `ReadsService` in-process.

## Layout

```
src/
  main.ts                     bootstrap: helmet, global filter/pipe, graceful shutdown
  config/configuration.ts     env config
  config/env.validation.ts    Joi schema — fails fast at boot on bad/missing env vars
  common/enums.ts             Verdict / RejectionReason / HumanBypassReason / SyncStatus
  common/guards/admin.guard.ts  x-api-key guard for dashboard + export (fails closed)
  common/filters/all-exceptions.filter.ts  consistent, non-leaky error responses
  database/database.module.ts TypeORM connection — schema via `synchronize`, no migrations
  auth/                       device-token entity, service, Bearer guard
  storage/                    StorageService (abstract) + Local/S3 drivers
  reads/                      ReadEntity, DTOs, final-correction derivation, ReadsService
  sync/                       multipart ingestion controller + service (zip-bomb guarded)
  dashboard/                  admin read/stats/image APIs
  export/                     streaming CSV export (formula-injection safe)
  health/                     GET /health — DB connectivity probe for LB/k8s
  web/                         server-rendered dashboard controller (GET /ui/*)
  views/                       Handlebars templates (pages + partials/) for the dashboard
  public/css/                  dashboard stylesheet, served as static assets
  scripts/seed-device-token.ts  enrol a device, print one-time token
```

## Setup

### Option A — everything in Docker

```bash
cp .env.example .env
docker compose up --build         # db + app
# http://localhost:3000/ui  and  http://localhost:3000/health
```

`docker-compose.yml` runs both Postgres and the app (`Dockerfile`, multi-stage —
the runtime image only ships production deps). The `app` service waits for the
DB healthcheck, then starts; the schema is created/updated automatically on
boot via TypeORM `synchronize` (see `database.module.ts`) — no separate
migration step.

### Option B — Postgres in Docker, app on the host (faster iteration)

```bash
cp .env.example .env
docker compose up -d db          # local Postgres only (prod = Oman-hosted, spec §2)
npm install
npm run build

npm run start:dev                # http://localhost:3000
# (auth is disabled for the POC — no token/api-key needed to call the endpoints)
```

Env vars are validated at boot (`src/config/env.validation.ts`) — a missing or
malformed value fails startup immediately with a clear message instead of
surfacing later as an obscure runtime error.

`DB_SYNCHRONIZE=true` (the `.env.example` default, and the only supported mode
right now) creates/updates tables from the entities on every boot — there are
no migration files to generate or run. This is a deliberate simplification
for this project's current stage; if the schema later needs reviewable,
versioned changes instead, TypeORM migrations can be reintroduced the same
way they were set up before (a CLI `DataSource`, `migration:generate/run`
scripts, `synchronize: false`).

## API

Interactive docs: **`GET /api/docs`** (Swagger UI) — every endpoint below,
request/response schemas (`ReadRecordDto`, `SyncBatchResponse`, `ReadEntity`,
`StatsResponseDto`, `PaginatedReadsDto`, ...), and a "Try it out" console.
Raw spec at `GET /api/docs-json` (OpenAPI 3.0 JSON) or `GET /api/docs-yaml`.
Security schemes for the (currently unenforced) admin API key and device
bearer token are declared for documentation purposes, matching the "auth
disabled for POC" posture elsewhere — no endpoint actually requires them yet.
`src/web/web.controller.ts` (the `/ui/*` HTML dashboard) is excluded from the
spec via `@ApiExcludeController()` since it isn't part of the JSON API.

### Sync (device → backend) — spec §3
`POST /api/v1/sync`  ·  `multipart/form-data`   _(auth disabled for POC)_

Full integration walkthrough for the Android side (field-by-field record
schema, image-matching rules, retry/idempotency semantics, a working Kotlin
example): **[`docs/android-sync-integration.md`](docs/android-sync-integration.md)**.

- field `records` — JSON array of ≤ 50 read records (schema = spec §4.1)
- file  `images`  — one zip containing every referenced `image_path_raw` / `image_path_ann`

Response (per-record, so the device updates each row independently — §3.3):
```json
{
  "received": 2, "succeeded": 1, "failed": 1,
  "results": [
    { "record_id": "…", "status": "SUCCESS" },
    { "record_id": "…", "status": "FAILED", "detail": "image not found in zip: …" }
  ]
}
```

### Dashboard — spec §8  _(auth disabled for POC)_
- `GET /api/v1/dashboard/stats?from&to&date_field&capture_status` — counts by verdict / rejection reason, correction rate, mismatch count, retake metrics
- `GET /api/v1/dashboard/reads?from&to&verdict&capture_status&account_id&device_id&technician_id&page&limit`
- `GET /api/v1/dashboard/reads/:id`
- `GET /api/v1/dashboard/reads/:id/image/:kind` (`kind` = `raw` | `ann`)

`capture_status` is `FINAL` (default) | `RETAKEN` | `ABANDONED` | `all` — see
[Capture sessions](#capture-sessions-43) below.

### CSV export — spec §7  _(auth disabled for POC)_
- `GET /api/v1/export/csv?from&to&date_field&capture_status` — streams the full schema as CSV.
  The app never generates CSV; this is backend-only. Defaults to `capture_status=all`,
  deliberately unlike the dashboard: an export is a raw dump for analysis/training,
  where the discarded capture attempts are the point.

## Dashboard UI  _(auth disabled for POC, same as the API)_

Server-rendered pages at `/ui/*` — open `http://localhost:3000/ui` after
`npm run start:dev`. No separate app, no JS build: `src/web/web.controller.ts`
calls `ReadsService` directly and renders Handlebars views from `src/views/`.

- `GET /ui` → redirects to `/ui/dashboard`
- `GET /ui/dashboard` — stats cards (total, corrected, correction rate, final
  mismatches) + breakdowns by verdict and rejection reason, with the same
  `from`/`to`/`date_field`/`account_id`/`device_id`/`technician_id` filters as
  the API, and an **Export CSV** link that carries the current filters through
  to `/api/v1/export/csv`.
- `GET /ui/reads` — filterable, paginated table of reads (adds a `verdict`
  filter over the dashboard page), each row linking to its detail page.
- `GET /ui/reads/:id` — raw + annotated images side by side, then every field
  grouped (identity, location, raw AI values, verdict, human corrections,
  final derived values, sync/provenance). Renders a plain "not found" page
  (not a JSON 500) for a bad or missing id.

Filters are submitted as plain GET forms (no client-side JS), so the URL is
always the shareable, bookmarkable state of a page. All three routes reuse
`ReadFilterQueryDto`/`ReadListQueryDto` — the same whitelist-validated `date_field`
used by the JSON API — so the UI can't reopen the SQL-injection vector that was
fixed there.

## Manual testing walkthrough

With the stack up (either Setup option), everything below hits `localhost:3000`.

```bash
# 1. Health check
curl -s http://localhost:3000/health

# 2. Sync a batch — device_id/image_path_raw/image_path_ann must match the
#    entries inside the zip. Adjust the paths below and re-zip your own
#    sample images, or use any small JPEGs named raw1.jpg / ann1.jpg.
mkdir -p /tmp/vizforce-sample && cd /tmp/vizforce-sample
cp /path/to/some.jpg raw1.jpg
cp /path/to/some.jpg ann1.jpg
zip -q images.zip raw1.jpg ann1.jpg

RECORD_ID=$(node -e "console.log(require('crypto').randomUUID())")
cat > records.json <<EOF
[{
  "record_id": "$RECORD_ID",
  "device_id": "DEV-001",
  "technician_id": "TECH-9",
  "verdict": "ACCEPTED",
  "ai_serial_number": "SN123456",
  "ai_brandname": "Itron",
  "ai_read_m3": "0123",
  "ai_read_litres": "456",
  "confidence_m3": 0.98,
  "confidence_litres": 0.95,
  "image_path_raw": "raw1.jpg",
  "image_path_ann": "ann1.jpg",
  "captured_at": "2026-07-20T10:00:00Z",
  "gis_coordinates": { "x": 58.4, "y": 23.6, "accuracy": 5.2 }
}]
EOF

curl -s -X POST http://localhost:3000/api/v1/sync \
  -F "records=<records.json;type=application/json" \
  -F "images=@images.zip;type=application/zip"
# -> {"received":1,"succeeded":1,"failed":0,"results":[{"record_id":"...","status":"SUCCESS"}]}

# Re-run the same curl again unchanged: still SUCCESS, still one row (idempotency, §3.5).

# 3. Dashboard / reads / export APIs
curl -s "http://localhost:3000/api/v1/dashboard/stats"
curl -s "http://localhost:3000/api/v1/dashboard/reads?limit=5"
curl -s "http://localhost:3000/api/v1/dashboard/reads/$RECORD_ID"
curl -s -o raw.jpg "http://localhost:3000/api/v1/dashboard/reads/$RECORD_ID/image/raw"
curl -s "http://localhost:3000/api/v1/export/csv" | head -5

# 4. Same data, rendered — open in a browser:
#      http://localhost:3000/ui/dashboard
#      http://localhost:3000/ui/reads
#      http://localhost:3000/ui/reads/<RECORD_ID>

# 5. Interactive API docs — open in a browser:
#      http://localhost:3000/api/docs

# 6. Hardening checks
curl -s "http://localhost:3000/api/v1/dashboard/stats?date_field=nonsense"   # -> 400, not 500
curl -s -o /dev/null -w "%{http_code}\n" \
  "http://localhost:3000/api/v1/dashboard/reads/not-a-uuid"                 # -> 400
```

Shut down with `docker compose down` (add `-v` to also drop the Postgres/storage
volumes and start clean next time).

## Key behaviours (mapped to spec)

- **Idempotency (§3.5):** `record_id` is the primary key. A retried batch whose ack
  was lost is a SUCCESS no-op — never a duplicate row. `task_id` is never a key.
- **Raw AI immutable (§4.2):** `ai_read_m3/litres`, `ai_serial_number`, `ai_brandname`
  are stored once and never modified. Corrections live only in `human_correction_*`.
- **`final_correction_*` derived (§4.2):** backend re-derives on ingest
  (correction if present, else raw / collated read). Keeps the device value when sent,
  but sets `final_mismatch = true` for audit when device and backend disagree.
- **Auth: DISABLED for POC (per request).** All endpoints are open. The device-token
  infra (`src/auth`, `seed:token`) is kept intact — re-add `@UseGuards(...)` to re-enable.
  `AdminGuard` refuses to authenticate (500, not silently-open) if `ADMIN_API_KEY`
  is left unset or at the documented dev default — set a real secret first.
- **account_id forced (POC):** every ingested read is stored with a single fixed
  `account_id` (`FIXED_ACCOUNT_ID`, default `POC-ACCOUNT`); the device value is ignored for now.

## Capture sessions (§4.3)

A technician usually takes several photos of the same meter before one is good
enough — shoot, see a bad OCR result, hit Retake, shoot again. **Every one of
those photos is ingested**, not just the keeper: the discarded frames paired
with what the model made of them are the most useful training data here, and
they show *why* a given meter is hard to read.

Four columns carry it, all optional on the wire (records without them are
stored as `FINAL` / attempt 1, so older app builds keep working unchanged):

| Column | Meaning |
|---|---|
| `capture_session_id` | Shared by every photo of one meter. Indexed, not unique. |
| `capture_attempt` | 1-based order within the session. |
| `capture_status` | `FINAL` \| `RETAKEN` \| `ABANDONED` |
| `discard_reason` | Why a non-`FINAL` attempt lost out. Open string, not an enum. |

`FINAL` is the attempt the technician submitted (at most one per session),
`RETAKEN` is one they re-shot, and `ABANDONED` is one captured but never
resolved — the app closed mid-session. The app queues a record at shutter
time rather than at submit time, so a session that's abandoned still arrives;
that also means a session may legitimately have **no `FINAL` row**.

Three photos retaken and the fourth submitted = **four rows**, one
`capture_session_id`, attempts 1–3 `RETAKEN` and attempt 4 `FINAL`.

**Everything that reads reads defaults to `capture_status=FINAL`** — the
dashboard, the reads list, and every rate in `stats`. Counting discarded
photos as reads would double-count a single meter and drag every rate down, so
seeing them is opt-in via the `capture_status` filter (`RETAKEN`,
`ABANDONED`, or `all`). The CSV export is the one deliberate exception and
defaults to `all`. `stats` additionally returns `submitted_reads`,
`retaken_photos`, `abandoned_photos`, `sessions_with_retakes` and
`retake_rate`, each pinning `capture_status` itself so the numbers don't shift
when someone toggles a view filter.

The read-detail page (`/ui/reads/:id`) shows the whole session inline, so a
read is never presented as if it were a clean first-time capture when it took
four tries.

## Production hardening applied

A security/correctness pass over the whole codebase. Everything below is implemented,
not just noted:

- **SQL injection fixed.** `dashboard`/`export`'s `date_field` query param used to be
  spliced unvalidated into a raw SQL fragment (`ReadsService.applyRange`). It's now
  validated against a whitelist at the DTO layer (`ReadFilterQueryDto`) *and*
  re-checked inside `applyRange` as defense in depth.
- **Admin auth hardened.** `AdminGuard` now does a constant-time key comparison and
  fails closed if `ADMIN_API_KEY` is unset or left at the dev default.
- **Env validation at boot** (`config/env.validation.ts`, Joi) — bad config fails
  fast with a clear message instead of an obscure runtime error later.
- **Rate limiting** — `@nestjs/throttler` applied globally (`RATE_LIMIT_TTL_SECONDS`
  / `RATE_LIMIT_MAX`, default 100 req/60s per IP); `/health` is exempt.
- **Vulnerable deps reachable from the unauthenticated `/sync` upload bumped:**
  `adm-zip` → `^0.6.0` (fixes a crafted-zip 4GB-allocation DoS, GHSA-xcpc-8h2w-3j85)
  and `multer` → `2.2.0` via an npm `overrides` pin (fixes several DoS advisories),
  without a NestJS major-version bump.
- **Zip-bomb guard** (`SyncService.guardAgainstZipBomb`) — rejects a sync batch zip
  before any entry is decompressed if it has too many entries, an implausible
  compression ratio, or declares more uncompressed content than
  `SYNC_MAX_ZIP_UNCOMPRESSED_BYTES`.
- **Security headers** — `helmet()` applied in `main.ts`.
- **`trust proxy` enabled** — correct client IPs behind a load balancer (rate
  limiting, logging).
- **Graceful shutdown** — `app.enableShutdownHooks()`, so SIGTERM during a deploy
  drains in-flight DB work instead of cutting it off.
- **Consistent, non-leaky error responses** — `AllExceptionsFilter` gives every
  error the same JSON shape and logs unexpected (non-`HttpException`) errors with
  their stack server-side, while the client only ever sees "Internal server error"
  for those — never a raw DB/driver message.
- **CSV formula-injection fixed** — `export.service.ts` prefixes any cell starting
  with `= + - @` (or tab/CR) with `'` so a free-text field (e.g. a technician's
  typed correction) can't execute as a formula when the export is opened in Excel/Sheets.
- **`GET /health`** — DB-connectivity liveness/readiness probe for a load balancer
  or k8s, unauthenticated and rate-limit-exempt by design.

Residual, lower-priority `npm audit` findings (moderate, mostly `@nestjs/*` v10→v11
transitive deps and CLI/build-time tooling, not reachable at runtime) are tracked but
not fixed here — closing them means a NestJS major-version bump, which is a separate,
larger piece of work with its own regression risk. This includes a `js-yaml` advisory
pulled in by `@nestjs/swagger` (high severity, but about `.load()`-ing malicious YAML;
`@nestjs/swagger` only ever calls `.dump()` on our own generated OpenAPI document for
its optional `/api/docs-yaml` endpoint, never `.load()` on attacker input, so it isn't
reachable through our usage).

## §10 fixes applied

- `acccount_id` → **`account_id`**.
- `final_correction_sn` copies **`human_correction_sn`** (not `_read`).
- `final_correction_brand` copies **`human_correction_brand`** (not `_read`).
- `captured_at` / `sync_at` standardised to **ISO 8601 / timestamptz**.
- GIS stored as `gis_x` / `gis_y` / `gis_accuracy` (accuracy still TBD, §10.1).

## Decisions made

- **Image storage driver — S3.** `STORAGE_DRIVER=s3` selects `S3StorageService`
  (`src/storage/s3-storage.service.ts`), which preserves the same
  `/vizforce/images/{YYYY-MM-DD}/{device_id}/...` relative-path keys as the local
  driver, under an optional `STORAGE_S3_PREFIX`. Config: `STORAGE_S3_BUCKET`,
  `STORAGE_S3_REGION`, `STORAGE_S3_PREFIX`. `STORAGE_S3_ENDPOINT` /
  `STORAGE_S3_FORCE_PATH_STYLE` are only for S3-compatible endpoints (e.g. MinIO,
  should that be needed later) — leave blank for real AWS S3. Credentials use the
  default AWS SDK chain (env vars / instance role), not app config. `local` stays
  the dev default.
- **Read collation format — confirmed.** `<m3>.<litres>` via
  `READ_COLLATION_SEPARATOR` (default `.`) is final.
- **Auth — stays disabled for the POC.** No change; the device-token infra
  (`src/auth`, `seed:token`) and `AdminGuard` remain intact and unused. Re-add
  `@UseGuards(...)` on `/sync` (device Bearer) and dashboard/export (admin) when
  auth is ready to turn on (§9).
- **Backend retention policy — no server-side purge.** The backend is the system
  of record / audit trail: reads and images are kept indefinitely regardless of
  the device's 90-day/on-sync purge (§10.4). No retention job is built.
- **GIS vs GPS — same field, confirmed.** The device's `gps_coordinates` and the
  record's `gis_coordinates` are the same value; ingestion maps the single
  `gis_coordinates` payload field to `gis_x` / `gis_y` / `gis_accuracy` (§10).

## Still open (out of scope here)

- **WFM integration (§5)** — deferred to post-MVP / RFP; not built here.
