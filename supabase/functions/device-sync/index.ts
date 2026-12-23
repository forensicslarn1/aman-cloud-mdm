import { handleCorsPreflight } from "../_shared/cors.ts";
import { authenticateDevice } from "../_shared/device-auth.ts";
import { errorResponse, jsonResponse, requireMethod } from "../_shared/http.ts";
import { createServiceClient } from "../_shared/supabase.ts";

interface AssignedPolicyRelation {
  policies: {
    id: string;
    name: string;
    version: number;
    payload: Record<string, unknown>;
    is_active: boolean;
    updated_at: string;
  } | null;
}

interface CommandRow {
  id: string;
  command_type: string;
  payload: Record<string, unknown>;
  status: string;
  issued_at: string;
  delivered_at: string | null;
  expires_at: string | null;
}

Deno.serve(async (req: Request): Promise<Response> => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const methodError = requireMethod(req, ["GET", "POST"]);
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

  const { data: assignmentData, error: policyError } = await supabase
    .from("policy_assignments")
    .select(
      "policies ( id, name, version, payload, is_active, updated_at )",
    )
    .eq("device_id", device.id)
    .eq("is_active", true)
    .maybeSingle();

  if (policyError) {
    console.error("policy lookup failed:", policyError.message);
    return errorResponse(500, "policy_lookup_failed", "Unable to load active device policy");
  }

  const assignedPolicy = (assignmentData as AssignedPolicyRelation | null)?.policies;
  const activePolicy = assignedPolicy && assignedPolicy.is_active
    ? {
      id: assignedPolicy.id,
      name: assignedPolicy.name,
      version: assignedPolicy.version,
      payload: assignedPolicy.payload,
      updated_at: assignedPolicy.updated_at,
    }
    : null;

  const { data: commandsData, error: commandsError } = await supabase.rpc(
    "claim_device_commands",
    { p_device_id: device.id },
  );

  if (commandsError) {
    console.error("command claim failed:", commandsError.message);
    return errorResponse(500, "commands_fetch_failed", "Unable to retrieve pending commands");
  }

  const serverTime = new Date().toISOString();
  const { error: touchError } = await supabase
    .from("devices")
    .update({ last_seen_at: serverTime })
    .eq("id", device.id);

  if (touchError) {
    console.error("device last_seen update failed:", touchError.message);
  }

  const commands = (Array.isArray(commandsData) ? commandsData : []) as CommandRow[];

  return jsonResponse({
    server_time: serverTime,
    device_id: device.id,
    policy: activePolicy,
    commands: commands.map((cmd) => ({
      id: cmd.id,
      type: cmd.command_type,
      payload: cmd.payload,
      status: cmd.status,
      issued_at: cmd.issued_at,
      delivered_at: cmd.delivered_at,
      expires_at: cmd.expires_at,
    })),
  });
});
