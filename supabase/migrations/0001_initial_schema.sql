-- aman-cloud-mdm: Phase 1 initial PostgreSQL schema
-- Enterprise Android MDM backend (separate from aman-agent and 4nsicsLarn-Studio)
--
-- Security model:
--   * Row-Level Security (RLS) is enabled on every application table.
--   * Plaintext enrollment and device tokens are never stored; only SHA-256 hex
--     digests are persisted.
--   * Anonymous (`anon`) clients have no policies and therefore zero access.
--   * Authenticated dashboard administrators require
--     `auth.jwt() -> 'app_metadata' ->> 'role' = 'admin'`.
--   * Device-facing Edge Functions operate with `service_role` and enforce
--     strict per-device token authentication and ownership checks.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Helper functions & triggers
-- ---------------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    coalesce(auth.role(), '') = 'service_role'
    or coalesce((auth.jwt() -> 'app_metadata' ->> 'role'), '') = 'admin';
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated, service_role;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- policies
-- ---------------------------------------------------------------------------

create table public.policies (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) > 0),
  description text,
  version integer not null check (version >= 1),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint policies_name_version_unique unique (name, version)
);

create index idx_policies_active on public.policies (is_active, updated_at desc);

create trigger trg_policies_updated_at
  before update on public.policies
  for each row execute function public.set_updated_at();

alter table public.policies enable row level security;

create policy policies_admin_all
  on public.policies
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- enrollment_tokens
-- ---------------------------------------------------------------------------

create table public.enrollment_tokens (
  id uuid primary key default gen_random_uuid(),
  label text not null check (char_length(trim(label)) > 0),
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  default_policy_id uuid references public.policies(id) on delete set null,
  max_uses integer not null default 1 check (max_uses >= 1),
  used_count integer not null default 0 check (used_count >= 0 and used_count <= max_uses),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_enrollment_tokens_active
  on public.enrollment_tokens (expires_at)
  where revoked_at is null;

create or replace function public.normalize_enrollment_token_hash()
returns trigger
language plpgsql
as $$
begin
  new.token_hash := lower(trim(new.token_hash));
  return new;
end;
$$;

create trigger trg_enrollment_tokens_normalize_hash
  before insert or update of token_hash on public.enrollment_tokens
  for each row execute function public.normalize_enrollment_token_hash();

create trigger trg_enrollment_tokens_updated_at
  before update on public.enrollment_tokens
  for each row execute function public.set_updated_at();

alter table public.enrollment_tokens enable row level security;

create policy enrollment_tokens_admin_all
  on public.enrollment_tokens
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- devices
-- ---------------------------------------------------------------------------

create table public.devices (
  id uuid primary key default gen_random_uuid(),
  external_id text unique check (external_id is null or char_length(trim(external_id)) > 0),
  device_token_hash text not null unique check (device_token_hash ~ '^[0-9a-f]{64}$'),
  enrollment_token_id uuid references public.enrollment_tokens(id) on delete set null,
  display_name text,
  manufacturer text,
  model text,
  serial_number text,
  android_version text,
  api_level integer check (api_level is null or api_level >= 1),
  agent_version text,
  battery_level smallint check (battery_level is null or (battery_level >= 0 and battery_level <= 100)),
  is_charging boolean,
  applied_policy_id uuid references public.policies(id) on delete set null,
  applied_policy_version integer check (applied_policy_version is null or applied_policy_version >= 1),
  status text not null default 'ACTIVE' check (status in ('ACTIVE', 'SUSPENDED', 'WIPED', 'DECOMMISSIONED')),
  enrolled_at timestamptz not null default now(),
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_devices_status_last_seen on public.devices (status, last_seen_at desc nulls last);
create index idx_devices_enrollment_token on public.devices (enrollment_token_id);

create or replace function public.normalize_device_token_hash()
returns trigger
language plpgsql
as $$
begin
  new.device_token_hash := lower(trim(new.device_token_hash));
  return new;
end;
$$;

create trigger trg_devices_normalize_hash
  before insert or update of device_token_hash on public.devices
  for each row execute function public.normalize_device_token_hash();

create trigger trg_devices_updated_at
  before update on public.devices
  for each row execute function public.set_updated_at();

alter table public.devices enable row level security;

create policy devices_admin_all
  on public.devices
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- policy_assignments
-- ---------------------------------------------------------------------------

create table public.policy_assignments (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  policy_id uuid not null references public.policies(id) on delete restrict,
  is_active boolean not null default true,
  assigned_by uuid references auth.users(id) on delete set null,
  assigned_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index idx_policy_assignments_one_active_per_device
  on public.policy_assignments (device_id)
  where is_active = true;

create index idx_policy_assignments_policy on public.policy_assignments (policy_id) where is_active = true;

create trigger trg_policy_assignments_updated_at
  before update on public.policy_assignments
  for each row execute function public.set_updated_at();

alter table public.policy_assignments enable row level security;

create policy policy_assignments_admin_all
  on public.policy_assignments
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- commands
-- Lifecycle: PENDING -> DELIVERED -> APPLIED | FAILED
-- (Direct PENDING -> APPLIED | FAILED is permitted when a device reports
-- execution without an intervening sync acknowledgement; terminal states
-- APPLIED and FAILED cannot revert.)
-- ---------------------------------------------------------------------------

create table public.commands (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  command_type text not null check (char_length(trim(command_type)) > 0),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object'),
  status text not null default 'PENDING' check (status in ('PENDING', 'DELIVERED', 'APPLIED', 'FAILED')),
  result jsonb,
  error_message text,
  issued_by uuid references auth.users(id) on delete set null,
  issued_at timestamptz not null default now(),
  delivered_at timestamptz,
  applied_at timestamptz,
  failed_at timestamptz,
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);

create index idx_commands_device_pending
  on public.commands (device_id, issued_at asc)
  where status in ('PENDING', 'DELIVERED');

create index idx_commands_status on public.commands (status, issued_at desc);

create or replace function public.enforce_command_lifecycle()
returns trigger
language plpgsql
as $$
begin
  if old.status in ('APPLIED', 'FAILED') and new.status <> old.status then
    raise exception 'Cannot transition command % from terminal status % to %',
      old.id, old.status, new.status
      using errcode = '22023';
  end if;

  if old.status = 'DELIVERED' and new.status = 'PENDING' then
    raise exception 'Cannot transition command % from DELIVERED back to PENDING', old.id
      using errcode = '22023';
  end if;

  if new.status = 'DELIVERED' and new.delivered_at is null then
    new.delivered_at := now();
  elsif new.status = 'APPLIED' and new.applied_at is null then
    new.applied_at := now();
  elsif new.status = 'FAILED' and new.failed_at is null then
    new.failed_at := now();
  end if;

  new.updated_at := now();
  return new;
end;
$$;

create trigger trg_commands_lifecycle
  before update on public.commands
  for each row execute function public.enforce_command_lifecycle();

alter table public.commands enable row level security;

create policy commands_admin_all
  on public.commands
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- apps
-- Mandatory SHA-256 integrity digest stored normalized as lowercase 64-hex.
-- ---------------------------------------------------------------------------

create table public.apps (
  id uuid primary key default gen_random_uuid(),
  package_name text not null check (char_length(trim(package_name)) > 0),
  display_name text not null check (char_length(trim(display_name)) > 0),
  version_name text not null check (char_length(trim(version_name)) > 0),
  version_code bigint not null check (version_code >= 1),
  download_url text not null check (download_url ~ '^https://'),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  size_bytes bigint check (size_bytes is null or size_bytes >= 0),
  is_active boolean not null default true,
  is_mandatory boolean not null default false,
  min_api_level integer check (min_api_level is null or min_api_level >= 1),
  release_notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint apps_package_version_code_unique unique (package_name, version_code)
);

create index idx_apps_active_package
  on public.apps (package_name, version_code desc)
  where is_active = true;

create or replace function public.normalize_app_sha256()
returns trigger
language plpgsql
as $$
begin
  new.sha256 := lower(trim(new.sha256));
  return new;
end;
$$;

create trigger trg_apps_normalize_sha256
  before insert or update of sha256 on public.apps
  for each row execute function public.normalize_app_sha256();

create trigger trg_apps_updated_at
  before update on public.apps
  for each row execute function public.set_updated_at();

alter table public.apps enable row level security;

create policy apps_admin_all
  on public.apps
  for all
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ---------------------------------------------------------------------------
-- device_reports
-- Includes security_state JSONB for patch levels and CVE compliance telemetry.
-- ---------------------------------------------------------------------------

create table public.device_reports (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.devices(id) on delete cascade,
  battery_level smallint check (battery_level is null or (battery_level >= 0 and battery_level <= 100)),
  is_charging boolean,
  android_version text,
  api_level integer check (api_level is null or api_level >= 1),
  agent_version text,
  applied_policy_version integer check (applied_policy_version is null or applied_policy_version >= 1),
  command_results jsonb not null default '[]'::jsonb check (jsonb_typeof(command_results) = 'array'),
  security_state jsonb check (security_state is null or jsonb_typeof(security_state) = 'object'),
  reported_at timestamptz not null default now()
);

create index idx_device_reports_device_time
  on public.device_reports (device_id, reported_at desc);

create index idx_device_reports_security_state_gin
  on public.device_reports using gin (security_state)
  where security_state is not null;

alter table public.device_reports enable row level security;

create policy device_reports_admin_select
  on public.device_reports
  for select
  to authenticated
  using (public.is_admin());

create policy device_reports_admin_delete
  on public.device_reports
  for delete
  to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------------------
-- Atomic RPC helpers for service_role Edge Functions
-- ---------------------------------------------------------------------------

-- Atomically validates and consumes an enrollment token, inserts the device,
-- and assigns the token's default policy (if configured). Because all steps
-- run in a single transaction, a conflict (e.g., duplicate external_id) rolls
-- back token consumption automatically.
create or replace function public.enroll_device_with_token(
  p_token_hash text,
  p_device_token_hash text,
  p_external_id text default null,
  p_display_name text default null,
  p_manufacturer text default null,
  p_model text default null,
  p_serial_number text default null,
  p_android_version text default null,
  p_api_level integer default null,
  p_agent_version text default null
)
returns table (
  device_id uuid,
  enrolled_at timestamptz,
  status text,
  policy_id uuid
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_token public.enrollment_tokens%rowtype;
  v_device public.devices%rowtype;
begin
  update public.enrollment_tokens
     set used_count = used_count + 1
   where token_hash = lower(trim(p_token_hash))
     and revoked_at is null
     and expires_at > now()
     and used_count < max_uses
  returning * into v_token;

  if not found then
    return;
  end if;

  insert into public.devices (
    external_id,
    device_token_hash,
    enrollment_token_id,
    display_name,
    manufacturer,
    model,
    serial_number,
    android_version,
    api_level,
    agent_version,
    last_seen_at
  )
  values (
    nullif(trim(coalesce(p_external_id, '')), ''),
    lower(trim(p_device_token_hash)),
    v_token.id,
    nullif(trim(coalesce(p_display_name, '')), ''),
    nullif(trim(coalesce(p_manufacturer, '')), ''),
    nullif(trim(coalesce(p_model, '')), ''),
    nullif(trim(coalesce(p_serial_number, '')), ''),
    nullif(trim(coalesce(p_android_version, '')), ''),
    p_api_level,
    nullif(trim(coalesce(p_agent_version, '')), ''),
    now()
  )
  returning * into v_device;

  if v_token.default_policy_id is not null then
    insert into public.policy_assignments (device_id, policy_id, is_active)
    values (v_device.id, v_token.default_policy_id, true);
  end if;

  return query
    select v_device.id, v_device.enrolled_at, v_device.status, v_token.default_policy_id;
end;
$$;

revoke all on function public.enroll_device_with_token(
  text, text, text, text, text, text, text, text, integer, text
) from public, anon, authenticated;
grant execute on function public.enroll_device_with_token(
  text, text, text, text, text, text, text, text, integer, text
) to service_role;

-- Atomically transitions non-expired PENDING commands to DELIVERED and returns
-- all active PENDING/DELIVERED commands for the device in issue order so sync
-- delivery is idempotent across transient network failures.
create or replace function public.claim_device_commands(
  p_device_id uuid
)
returns table (
  id uuid,
  command_type text,
  payload jsonb,
  status text,
  issued_at timestamptz,
  delivered_at timestamptz,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.commands c
     set status = 'DELIVERED',
         delivered_at = coalesce(c.delivered_at, now())
   where c.device_id = p_device_id
     and c.status = 'PENDING'
     and (c.expires_at is null or c.expires_at > now());

  return query
    select c.id, c.command_type, c.payload, c.status, c.issued_at, c.delivered_at, c.expires_at
      from public.commands c
     where c.device_id = p_device_id
       and c.status = 'DELIVERED'
       and (c.expires_at is null or c.expires_at > now())
     order by c.issued_at asc;
end;
$$;

revoke all on function public.claim_device_commands(uuid) from public, anon, authenticated;
grant execute on function public.claim_device_commands(uuid) to service_role;
