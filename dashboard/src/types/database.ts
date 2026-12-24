export type DeviceStatus = "ACTIVE" | "SUSPENDED" | "WIPED" | "DECOMMISSIONED";

export type CommandType = "LOCK" | "REBOOT" | "SYNC_POLICY" | "WIPE" | "CUSTOM";

export type CommandStatus = "PENDING" | "DELIVERED" | "APPLIED" | "FAILED";

export type JsonObject = Record<string, unknown>;

export interface PolicyRow {
  id: string;
  name: string;
  description: string | null;
  version: number;
  payload: JsonObject;
  is_active: boolean;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface EnrollmentTokenRow {
  id: string;
  label: string;
  token_hash: string;
  default_policy_id: string | null;
  max_uses: number;
  used_count: number;
  expires_at: string;
  revoked_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DeviceRow {
  id: string;
  external_id: string | null;
  enrollment_token_id: string | null;
  display_name: string | null;
  manufacturer: string | null;
  model: string | null;
  serial_number: string | null;
  android_version: string | null;
  api_level: number | null;
  agent_version: string | null;
  battery_level: number | null;
  is_charging: boolean | null;
  applied_policy_id: string | null;
  applied_policy_version: number | null;
  status: DeviceStatus;
  enrolled_at: string;
  last_seen_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PolicyAssignmentRow {
  id: string;
  device_id: string;
  policy_id: string;
  is_active: boolean;
  assigned_by: string | null;
  assigned_at: string;
  updated_at: string;
}

export interface CommandRow {
  id: string;
  device_id: string;
  command_type: string;
  payload: JsonObject;
  status: CommandStatus;
  result: JsonObject | null;
  error_message: string | null;
  issued_by: string | null;
  issued_at: string;
  delivered_at: string | null;
  applied_at: string | null;
  failed_at: string | null;
  expires_at: string | null;
  updated_at: string;
}

export interface AppRow {
  id: string;
  package_name: string;
  display_name: string;
  version_name: string;
  version_code: number;
  download_url: string;
  sha256: string;
  size_bytes: number | null;
  is_active: boolean;
  is_mandatory: boolean;
  min_api_level: number | null;
  release_notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface DeviceReportRow {
  id: string;
  device_id: string;
  battery_level: number | null;
  is_charging: boolean | null;
  android_version: string | null;
  api_level: number | null;
  agent_version: string | null;
  applied_policy_version: number | null;
  command_results: unknown[];
  security_state: JsonObject | null;
  reported_at: string;
}
