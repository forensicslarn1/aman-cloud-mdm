import { handleCorsPreflight } from "../_shared/cors.ts";
import { authenticateDevice } from "../_shared/device-auth.ts";
import { errorResponse, jsonResponse, requireMethod } from "../_shared/http.ts";
import { createServiceClient } from "../_shared/supabase.ts";

interface AppRow {
  id: string;
  package_name: string;
  display_name: string;
  version_name: string;
  version_code: number;
  download_url: string;
  sha256: string;
  size_bytes: number | null;
  is_mandatory: boolean;
  min_api_level: number | null;
  release_notes: string | null;
  updated_at: string;
}

Deno.serve(async (req: Request): Promise<Response> => {
  const preflight = handleCorsPreflight(req);
  if (preflight) return preflight;

  const methodError = requireMethod(req, ["GET"]);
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

  const url = new URL(req.url);
  const packageFilter = url.searchParams.get("package_name")?.trim() || null;
  const allVersions = url.searchParams.get("all_versions") === "true";

  let effectiveApiLevel: number | null = device.api_level;
  const apiLevelParam = url.searchParams.get("api_level");
  if (apiLevelParam !== null && apiLevelParam.trim().length > 0) {
    const parsedApiLevel = Number(apiLevelParam);
    if (!Number.isInteger(parsedApiLevel) || parsedApiLevel < 1 || parsedApiLevel > 100) {
      return errorResponse(
        400,
        "invalid_request",
        "api_level query parameter must be an integer between 1 and 100",
      );
    }
    effectiveApiLevel = parsedApiLevel;
  }

  let query = supabase
    .from("apps")
    .select(
      "id, package_name, display_name, version_name, version_code, download_url, sha256, size_bytes, is_mandatory, min_api_level, release_notes, updated_at",
    )
    .eq("is_active", true)
    .order("package_name", { ascending: true })
    .order("version_code", { ascending: false });

  if (packageFilter) {
    query = query.eq("package_name", packageFilter);
  }

  if (effectiveApiLevel !== null) {
    query = query.or(`min_api_level.is.null,min_api_level.lte.${effectiveApiLevel}`);
  }

  const { data, error } = await query;
  if (error) {
    console.error("apps manifest lookup failed:", error.message);
    return errorResponse(500, "manifest_fetch_failed", "Unable to retrieve apps manifest");
  }

  const rows = (Array.isArray(data) ? data : []) as AppRow[];
  const apps: AppRow[] = [];

  if (allVersions) {
    apps.push(...rows);
  } else {
    const seenPackages = new Set<string>();
    for (const row of rows) {
      if (!seenPackages.has(row.package_name)) {
        seenPackages.add(row.package_name);
        apps.push(row);
      }
    }
  }

  return jsonResponse({
    generated_at: new Date().toISOString(),
    device_id: device.id,
    apps: apps.map((app) => ({
      id: app.id,
      package_name: app.package_name,
      display_name: app.display_name,
      version_name: app.version_name,
      version_code: app.version_code,
      download_url: app.download_url,
      sha256: app.sha256,
      size_bytes: app.size_bytes,
      is_mandatory: app.is_mandatory,
      min_api_level: app.min_api_level,
      release_notes: app.release_notes,
      updated_at: app.updated_at,
    })),
  });
});
