# aman-cloud-mdm

Enterprise Android MDM platform built with Supabase (PostgreSQL + RLS + Edge Functions), a React/Vite/TypeScript admin console (`dashboard/`), and a planned Phase 2 Kotlin Device Owner agent (`android-agent/`).

This repository is intentionally independent from `aman-agent` and `4nsicsLarn-Studio`.

## Repository Structure

```text
.
├── .github/workflows/
│   └── deploy-supabase.yml      # Automated migrations + Edge Function deployment
├── android-agent/
│   └── README.md                # Phase 2 Kotlin Device Owner agent notes
├── dashboard/                   # React + Vite + TypeScript admin scaffold (Vercel-ready)
└── supabase/
    ├── config.toml              # Local config & verify_jwt=false for device endpoints
    ├── migrations/
    │   └── 0001_initial_schema.sql
    └── functions/
        ├── deno.json
        ├── _shared/             # CORS, crypto, HTTP, validation, auth, Supabase client
        ├── device-enroll/
        ├── device-sync/
        ├── device-report/
        └── apps-manifest/
```

## Database Schema & Security

Migration [`supabase/migrations/0001_initial_schema.sql`](supabase/migrations/0001_initial_schema.sql) defines seven tables, each with **Row-Level Security (RLS)** enabled:

- `devices` — enrolled device inventory, hardware metadata, telemetry snapshot, policy version, and SHA-256 hash of the device bearer token.
- `policies` — versioned JSONB policy definitions (`name` + `version` unique).
- `policy_assignments` — links each device to at most one active policy (partial unique index).
- `commands` — remote command queue with enforced status lifecycle (`PENDING` → `DELIVERED` → `APPLIED` | `FAILED`).
- `apps` — managed APK catalog with HTTPS-only `download_url` and mandatory normalized lowercase 64-hex `sha256`.
- `device_reports` — historical telemetry log including `command_results` and a GIN-indexed `security_state` JSONB column for patch levels and CVE compliance.
- `enrollment_tokens` — one-time or bounded-use enrollment tokens stored strictly as SHA-256 hashes with expiry and revocation support.

### Access Control

- Anonymous (`anon`) users have **zero** RLS policies and no access to any table.
- Authenticated dashboard administrators require `app_metadata.role = "admin"` in their Supabase JWT (server-managed; users cannot self-assign `app_metadata`).
- Device-facing Edge Functions use `SUPABASE_SERVICE_ROLE_KEY` server-side and authenticate requests using opaque SHA-256-hashed enrollment or device tokens.
- Plaintext enrollment tokens and device tokens are never persisted in PostgreSQL.

### Provisioning an Admin User

Assign the `admin` role in `raw_app_meta_data` via the Supabase Admin API or SQL editor (service role):

```sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role": "admin"}'::jsonb
where email = 'admin@example.com';
```

### Creating an Enrollment Token

Generate a high-entropy token offline, store only its SHA-256 hex digest in `public.enrollment_tokens`, and deliver the raw token to the device provisioning flow once:

```bash
TOKEN="$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=')"
HASH="$(printf '%s' "$TOKEN" | sha256sum | awk '{print $1}')"
echo "token=$TOKEN"
echo "sha256=$HASH"
```

## Edge Functions

All device functions run with `verify_jwt = false` because devices authenticate via opaque tokens rather than Supabase Auth JWTs.

- `POST /functions/v1/device-enroll` — atomically validates and consumes an enrollment token via `enroll_device_with_token`, registers the device (returning `409` on duplicate `external_id` without consuming the token), assigns `default_policy_id` if configured, and returns a unique `device_token` once (`201 Created`).
- `GET|POST /functions/v1/device-sync` — authenticates the device token, returns the active policy version and payload, atomically claims non-expired `PENDING` commands as `DELIVERED` via `claim_device_commands`, and updates `last_seen_at`.
- `POST /functions/v1/device-report` — authenticates the device token, updates `last_seen_at`, battery, Android version, API level, agent version, and `applied_policy_version`, applies scoped `command_results` (`APPLIED` / `FAILED`), and records an audit snapshot with optional `security_state` JSONB.
- `GET /functions/v1/apps-manifest` — authenticates the device token and returns active app versions with `download_url` and `sha256` (defaults to latest active version per package; supports `?package_name=`, `?api_level=`, and `?all_versions=true`).

## Dashboard (`dashboard/`)

Minimal React + Vite + TypeScript scaffold ready for Vercel deployment (set Vercel Root Directory to `dashboard`).

Environment variables (no defaults or hardcoded keys):

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`

Local development:

```bash
cd dashboard
cp .env.example .env
npm install
npm run dev
```

## CI/CD

`.github/workflows/deploy-supabase.yml` runs on pushes to `main` touching `supabase/**` (or manually via `workflow_dispatch`). Configure these repository secrets in GitHub:

- `SUPABASE_ACCESS_TOKEN`
- `SUPABASE_PROJECT_REF`
- `SUPABASE_DB_PASSWORD`
