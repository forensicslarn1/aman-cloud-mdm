import type { JsonObject } from "../types/database";

export function formatDateTime(value: string | null | undefined, locale = "en"): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-YE" : "en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function formatRelativeTime(value: string | null | undefined, locale = "en"): string {
  if (!value) return locale === "ar" ? "لم يتصل بعد" : "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  const diffSeconds = Math.round((date.getTime() - Date.now()) / 1000);
  const abs = Math.abs(diffSeconds);
  const rtf = new Intl.RelativeTimeFormat(locale === "ar" ? "ar" : "en", {
    numeric: "auto",
  });

  if (abs < 60) return rtf.format(diffSeconds, "second");
  if (abs < 3600) return rtf.format(Math.round(diffSeconds / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diffSeconds / 3600), "hour");
  return rtf.format(Math.round(diffSeconds / 86400), "day");
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB"];
  let value = bytes / 1024;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(1)} ${units[idx]}`;
}

export function deviceDisplayTitle(device: {
  display_name: string | null;
  model: string | null;
  manufacturer: string | null;
  external_id: string | null;
  id: string;
}): string {
  if (device.display_name?.trim()) return device.display_name.trim();
  const hardware = [device.manufacturer, device.model].filter(Boolean).join(" ").trim();
  if (hardware) return hardware;
  if (device.external_id?.trim()) return device.external_id.trim();
  return device.id.slice(0, 8);
}

export interface SecurityStateSummary {
  patchLevel: string | null;
  vendorPatchLevel: string | null;
  complianceStatus: string | null;
  fieldCount: number;
}

export function summarizeSecurityState(state: JsonObject | null | undefined): SecurityStateSummary | null {
  if (!state || typeof state !== "object" || Array.isArray(state)) return null;
  const keys = Object.keys(state);
  if (keys.length === 0) return null;

  const readStr = (...candidates: string[]): string | null => {
    for (const k of candidates) {
      const val = state[k];
      if (typeof val === "string" && val.trim().length > 0) return val.trim();
    }
    return null;
  };

  return {
    patchLevel: readStr(
      "system_spl",
      "security_patch_level",
      "os_patch_level",
      "patch_level",
      "systemSecurityPatchLevel",
    ),
    vendorPatchLevel: readStr("vendor_spl", "vendor_patch_level", "vendorSecurityPatchLevel"),
    complianceStatus: readStr("compliance_status", "status", "cve_status"),
    fieldCount: keys.length,
  };
}

export function parseJsonObject(input: string): { value: JsonObject } | { error: string } {
  const trimmed = input.trim();
  if (trimmed.length === 0) return { error: "JSON payload cannot be empty" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Invalid JSON syntax" };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { error: "Payload must be a JSON object ({ ... })" };
  }
  return { value: parsed as JsonObject };
}

export function getSupabaseErrorMessage(err: unknown): string {
  if (typeof err === "object" && err !== null) {
    const e = err as { message?: string; code?: string; details?: string };
    if (e.code === "23505") {
      return `Duplicate record conflict: ${e.details ?? e.message ?? "unique constraint violated"}`;
    }
    if (e.code === "23503") {
      return `Cannot complete operation because this record is referenced elsewhere: ${e.message ?? ""}`.trim();
    }
    if (e.message) return e.message;
  }
  return err instanceof Error ? err.message : "Unexpected error";
}
