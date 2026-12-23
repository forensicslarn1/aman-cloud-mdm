import { handleCorsPreflight } from "../_shared/cors.ts";
import { authenticateDevice } from "../_shared/device-auth.ts";
import { errorResponse, jsonResponse, readJsonObject, requireMethod } from "../_shared/http.ts";
import { createServiceClient } from "../_shared/supabase.ts";
import {
  isPlainObject,
  isUuid,
  readOptionalBoolean,
  readOptionalInt,
  readOptionalString,
} from "../_shared/validation.ts";

interface CommandResultInput {
  command_id: string;
  status: "APPLIED" | "FAILED";
  result: Record<string, unknown> | null;
  error_message: string | null;
}

interface CommandOutcome {
  command_id: string;
  outcome: "updated" | "skipped_terminal" | "not_found";
  status?: string;
}

const MAX_COMMAND_RESULTS = 100;

function parseCommandResults(
  raw: unknown,
): { value: CommandResultInput[] } | { error: string } {
  if (raw === undefined || raw === null) return { value: [] };
  if (!Array.isArray(raw)) return { error: "command_results must be an array" };
  if (raw.length > MAX_COMMAND_RESULTS) {
    return { error: `command_results cannot exceed ${MAX_COMMAND_RESULTS} items` };
  }

  const parsed: CommandResultInput[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!isPlainObject(item)) {
      return { error: `command_results[${i}] must be an object` };
    }
    if (!isUuid(item.command_id)) {
      return { error: `command_results[${i}].command_id must be a valid UUID` };
    }
    if (item.status !== "APPLIED" && item.status !== "FAILED") {
      return {
        error: `command_results[${i}].status must be either 'APPLIED' or 'FAILED'`,
      };
    }

    let resultObj: Record<string, unknown> | null = null;
    if (item.result !== undefined && item.result !== null) {
      if (!isPlainObject(item.result)) {
        return { error: `command_results[${i}].result must be a JSON object` };
      }
      resultObj = item.result;
    }

    const errorMsgRes = readOptionalString(item, "error_message", 1024);
    if ("error" in errorMsgRes) {
      return { error: `command_results[${i}].${errorMsgRes.error}` };
    }

    parsed.push({
      command_id: item.command_id.trim().toLowerCase(),
      status: item.status,
      result: resultObj,
      error_message: errorMsgRes.value,
    });
  }

  return { value: parsed };
}

Deno.serve(async (req: Request): Promise<Response> => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const methodError = requireMethod(req, ["POST"]);
  if (methodError) return methodError;

  let supabase;
  try {
    supabase = createServiceClient();
  } catch (err) {
    console.error("configuration error:", err instanceof Error ? err.message : String(err));
    return errorResponse(500, "server_configuration_error", "Backend is not properly configured");
  }

  const auth = await authenticateDevice(req, supabase);
  if ("error" in auth) return auth.error;
  const { device } = auth;

  const parsedBody = await readJsonObject(req);
  if ("error" in parsedBody) return parsedBody.error;
  const body = parsedBody.data;

  const batteryRes = readOptionalInt(body, "battery_level", 0, 100);
  const isChargingRes = readOptionalBoolean(body, "is_charging");
  const androidVersionRes = readOptionalString(body, "android_version", 64);
  const apiLevelRes = readOptionalInt(body, "api_level", 1, 100);
  const agentVersionRes = readOptionalString(body, "agent_version", 64);
  const appliedPolicyVersionRes = readOptionalInt(
    body,
    "applied_policy_version",
    1,
    1_000_000,
  );
  const commandResultsRes = parseCommandResults(body.command_results);

  const firstError = [
    batteryRes,
    isChargingRes,
    androidVersionRes,
    apiLevelRes,
    agentVersionRes,
    appliedPolicyVersionRes,
    commandResultsRes,
  ].find((res): res is { error: string } => "error" in res);

  if (firstError) {
    return errorResponse(400, "invalid_request", firstError.error);
  }

  let securityState: Record<string, unknown> | null = null;
  if (body.security_state !== undefined && body.security_state !== null) {
    if (!isPlainObject(body.security_state)) {
      return errorResponse(400, "invalid_request", "security_state must be a JSON object");
    }
    securityState = body.security_state;
  }

  const batteryLevel = (batteryRes as { value: number | null }).value;
  const isCharging = (isChargingRes as { value: boolean | null }).value;
  const androidVersion = (androidVersionRes as { value: string | null }).value;
  const apiLevel = (apiLevelRes as { value: number | null }).value;
  const agentVersion = (agentVersionRes as { value: string | null }).value;
  const appliedPolicyVersion = (appliedPolicyVersionRes as { value: number | null }).value;
  const commandResults = (commandResultsRes as { value: CommandResultInput[] }).value;

  const nowIso = new Date().toISOString();

  // Process command execution results scoped strictly to this authenticated device.
  const commandOutcomes: CommandOutcome[] = [];
  for (const item of commandResults) {
    const { data: existing, error: fetchError } = await supabase
      .from("commands")
      .select("id, status")
      .eq("id", item.command_id)
      .eq("device_id", device.id)
      .maybeSingle();

    if (fetchError) {
      console.error("command lookup failed:", fetchError.message);
      return errorResponse(500, "command_update_failed", "Failed to load command status");
    }

    if (!existing) {
      commandOutcomes.push({ command_id: item.command_id, outcome: "not_found" });
      continue;
    }

    if (existing.status === "APPLIED" || existing.status === "FAILED") {
      commandOutcomes.push({
        command_id: item.command_id,
        outcome: "skipped_terminal",
        status: existing.status,
      });
      continue;
    }

    const { error: updateCmdError } = await supabase
      .from("commands")
      .update({
        status: item.status,
        result: item.result,
        error_message: item.error_message,
        ...(item.status === "APPLIED" ? { applied_at: nowIso } : { failed_at: nowIso }),
      })
      .eq("id", item.command_id)
      .eq("device_id", device.id)
      .in("status", ["PENDING", "DELIVERED"]);

    if (updateCmdError) {
      console.error("command update failed:", updateCmdError.message);
      return errorResponse(500, "command_update_failed", "Failed to update command result");
    }

    commandOutcomes.push({
      command_id: item.command_id,
      outcome: "updated",
      status: item.status,
    });
  }

  // Build incremental update payload for devices table.
  const deviceUpdate: Record<string, unknown> = {
    last_seen_at: nowIso,
  };
  if (batteryLevel !== null) deviceUpdate.battery_level = batteryLevel;
  if (isCharging !== null) deviceUpdate.is_charging = isCharging;
  if (androidVersion !== null) deviceUpdate.android_version = androidVersion;
  if (apiLevel !== null) deviceUpdate.api_level = apiLevel;
  if (agentVersion !== null) deviceUpdate.agent_version = agentVersion;

  if (appliedPolicyVersion !== null) {
    deviceUpdate.applied_policy_version = appliedPolicyVersion;
    const { data: assignmentData } = await supabase
      .from("policy_assignments")
      .select("policy_id, policies ( id, version )")
      .eq("device_id", device.id)
      .eq("is_active", true)
      .maybeSingle();

    const assignedPolicy = (
      assignmentData as { policies: { id: string; version: number } | null } | null
    )?.policies;
    if (assignedPolicy && assignedPolicy.version === appliedPolicyVersion) {
      deviceUpdate.applied_policy_id = assignedPolicy.id;
    }
  }

  const { error: deviceUpdateError } = await supabase
    .from("devices")
    .update(deviceUpdate)
    .eq("id", device.id);

  if (deviceUpdateError) {
    console.error("device update failed:", deviceUpdateError.message);
    return errorResponse(500, "device_update_failed", "Failed to update device telemetry");
  }

  const { data: reportRow, error: reportError } = await supabase
    .from("device_reports")
    .insert({
      device_id: device.id,
      battery_level: batteryLevel,
      is_charging: isCharging,
      android_version: androidVersion,
      api_level: apiLevel,
      agent_version: agentVersion,
      applied_policy_version: appliedPolicyVersion,
      command_results: commandResults,
      security_state: securityState,
      reported_at: nowIso,
    })
    .select("id, reported_at")
    .single();

  if (reportError) {
    console.error("device report insert failed:", reportError.message);
    return errorResponse(500, "report_insert_failed", "Failed to persist device report");
  }

  return jsonResponse({
    report_id: reportRow.id,
    reported_at: reportRow.reported_at,
    device_id: device.id,
    command_outcomes: commandOutcomes,
  });
});
