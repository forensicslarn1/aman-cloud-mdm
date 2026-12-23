# android-agent (Phase 2)

This directory is reserved for the Phase 2 Kotlin **Device Owner** MDM agent for `aman-cloud-mdm`.

## Planned Architecture

- **Language & Platform:** Kotlin, Android `DevicePolicyManager` (Device Owner provisioning via QR code / DPC extras / ADB during staging).
- **Separate Project Boundary:** Independent from `aman-agent` and `4nsicsLarn-Studio`.
- **Token Handling:** Exchanges a one-time enrollment token for a unique device token during provisioning and stores it in Android Keystore–backed encrypted storage.
- **Integrity Verification:** Verifies downloaded APK binaries against the mandatory lowercase SHA-256 digest returned by `apps-manifest` before invoking silent package installation.
- **Optional Security State Telemetry:** Integrate [`androidx.security:security-state:1.1.0`](https://developer.android.com/jetpack/androidx/releases/security) to collect OS, vendor, kernel, and security module patch levels and submit them in the `security_state` JSONB object of `device-report` requests for CVE compliance evaluation.

## Backend API Contract (Phase 1 Ready)

| Endpoint | Method | Auth | Purpose |
| --- | --- | --- | --- |
| `/functions/v1/device-enroll` | `POST` | One-time `enrollment_token` in JSON body | Registers device and returns unique `device_token` (shown once) |
| `/functions/v1/device-sync` | `GET` / `POST` | `Authorization: Bearer <device_token>` or `X-Device-Token` | Fetches active policy version + payload and claims `PENDING` commands as `DELIVERED` |
| `/functions/v1/device-report` | `POST` | `Authorization: Bearer <device_token>` or `X-Device-Token` | Reports `last_seen`, battery, Android version, `applied_policy_version`, `command_results`, and optional `security_state` |
| `/functions/v1/apps-manifest` | `GET` | `Authorization: Bearer <device_token>` or `X-Device-Token` | Lists active app versions with HTTPS `download_url` and mandatory `sha256` |
