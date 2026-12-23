import { handleCorsPreflight } from "../_shared/cors.ts";
import { generateOpaqueToken, sha256Hex } from "../_shared/crypto.ts";
import { errorResponse, jsonResponse, readJsonObject, requireMethod } from "../_shared/http.ts";
import { createServiceClient } from "../_shared/supabase.ts";
import {
  readOptionalInt,
  readOptionalString,
  readRequiredString,
} from "../_shared/validation.ts";

interface EnrollRpcRow {
  device_id: string;
  enrolled_at: string;
  status: string;
  policy_id: string | null;
}

Deno.serve(async (req: Request): Promise<Response> => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const methodError = requireMethod(req, ["POST"]);
  if (methodError) return methodError;

  const parsed = await readJsonObject(req);
  if ("error" in parsed) return parsed.error;
  const body = parsed.data;

  const enrollmentTokenRes = readRequiredString(body, "enrollment_token", 512);
  if ("error" in enrollmentTokenRes) {
    return errorResponse(400, "invalid_request", enrollmentTokenRes.error);
  }

  const externalIdRes = readOptionalString(body, "external_id", 256);
  const displayNameRes = readOptionalString(body, "display_name", 256);
  const manufacturerRes = readOptionalString(body, "manufacturer", 128);
  const modelRes = readOptionalString(body, "model", 128);
  const serialNumberRes = readOptionalString(body, "serial_number", 128);
  const androidVersionRes = readOptionalString(body, "android_version", 64);
  const agentVersionRes = readOptionalString(body, "agent_version", 64);
  const apiLevelRes = readOptionalInt(body, "api_level", 1, 100);

  const firstError = [
    externalIdRes,
    displayNameRes,
    manufacturerRes,
    modelRes,
    serialNumberRes,
    androidVersionRes,
    agentVersionRes,
    apiLevelRes,
  ].find((res): res is { error: string } => "error" in res);

  if (firstError) {
    return errorResponse(400, "invalid_request", firstError.error);
  }

  let supabase;
  try {
    supabase = createServiceClient();
  } catch (err) {
    console.error("configuration error:", err instanceof Error ? err.message : String(err));
    return errorResponse(500, "server_configuration_error", "Backend is not properly configured");
  }

  const enrollmentTokenHash = await sha256Hex(enrollmentTokenRes.value);
  const deviceToken = generateOpaqueToken(32);
  const deviceTokenHash = await sha256Hex(deviceToken);

  const { data, error } = await supabase.rpc("enroll_device_with_token", {
    p_token_hash: enrollmentTokenHash,
    p_device_token_hash: deviceTokenHash,
    p_external_id: (externalIdRes as { value: string | null }).value,
    p_display_name: (displayNameRes as { value: string | null }).value,
    p_manufacturer: (manufacturerRes as { value: string | null }).value,
    p_model: (modelRes as { value: string | null }).value,
    p_serial_number: (serialNumberRes as { value: string | null }).value,
    p_android_version: (androidVersionRes as { value: string | null }).value,
    p_api_level: (apiLevelRes as { value: number | null }).value,
    p_agent_version: (agentVersionRes as { value: string | null }).value,
  });

  if (error) {
    if (error.code === "23505") {
      return errorResponse(
        409,
        "device_already_enrolled",
        "A device with the provided external_id is already registered",
      );
    }
    console.error("enrollment failed:", error.message);
    return errorResponse(500, "enrollment_failed", "Failed to enroll device");
  }

  const rows = Array.isArray(data) ? (data as EnrollRpcRow[]) : [];
  if (rows.length === 0) {
    return errorResponse(
      401,
      "invalid_enrollment_token",
      "Enrollment token is invalid, expired, revoked, or already consumed",
    );
  }

  const enrolled = rows[0];
  return jsonResponse(
    {
      device_id: enrolled.device_id,
      device_token: deviceToken,
      status: enrolled.status,
      enrolled_at: enrolled.enrolled_at,
      policy_id: enrolled.policy_id,
    },
    201,
  );
});
