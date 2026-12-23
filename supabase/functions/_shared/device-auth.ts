import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { sha256Hex } from "./crypto.ts";
import { errorResponse } from "./http.ts";

export interface AuthenticatedDevice {
  id: string;
  status: string;
  api_level: number | null;
  applied_policy_id: string | null;
  applied_policy_version: number | null;
}

export function extractDeviceToken(req: Request): string | null {
  const headerToken = req.headers.get("x-device-token");
  if (headerToken && headerToken.trim().length > 0) {
    return headerToken.trim();
  }

  const authHeader = req.headers.get("authorization");
  if (!authHeader) return null;

  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;

  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

export async function authenticateDevice(
  req: Request,
  supabase: SupabaseClient,
): Promise<{ device: AuthenticatedDevice } | { error: Response }> {
  const rawToken = extractDeviceToken(req);
  if (!rawToken) {
    return {
      error: errorResponse(
        401,
        "missing_device_token",
        "Provide a valid device token via Authorization: Bearer <token> or X-Device-Token",
      ),
    };
  }

  const tokenHash = await sha256Hex(rawToken);
  const { data, error } = await supabase
    .from("devices")
    .select("id, status, api_level, applied_policy_id, applied_policy_version")
    .eq("device_token_hash", tokenHash)
    .maybeSingle();

  if (error) {
    console.error("device lookup failed:", error.message);
    return {
      error: errorResponse(500, "auth_lookup_failed", "Unable to authenticate device"),
    };
  }

  if (!data) {
    return {
      error: errorResponse(401, "invalid_device_token", "Device token is invalid"),
    };
  }

  if (data.status !== "ACTIVE") {
    return {
      error: errorResponse(
        403,
        "device_not_active",
        `Device status is ${data.status} and cannot access MDM endpoints`,
      ),
    };
  }

  return { device: data as AuthenticatedDevice };
}
