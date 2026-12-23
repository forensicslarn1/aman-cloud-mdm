import { corsHeaders } from "./cors.ts";

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
  details?: Record<string, unknown>,
): Response {
  return jsonResponse(
    {
      error: {
        code,
        message,
        ...(details ? { details } : {}),
      },
    },
    status,
  );
}

export function requireMethod(req: Request, allowed: string[]): Response | null {
  if (!allowed.includes(req.method)) {
    const res = errorResponse(
      405,
      "method_not_allowed",
      `Method ${req.method} is not allowed. Expected: ${allowed.join(", ")}`,
    );
    res.headers.set("Allow", [...allowed, "OPTIONS"].join(", "));
    return res;
  }
  return null;
}

const MAX_BODY_BYTES = 256 * 1024;

export async function readJsonObject(
  req: Request,
): Promise<{ data: Record<string, unknown> } | { error: Response }> {
  const contentLength = req.headers.get("content-length");
  if (contentLength !== null) {
    const parsedLength = Number(contentLength);
    if (Number.isFinite(parsedLength) && parsedLength > MAX_BODY_BYTES) {
      return {
        error: errorResponse(413, "payload_too_large", "Request body exceeds maximum size"),
      };
    }
  }

  let text: string;
  try {
    text = await req.text();
  } catch {
    return {
      error: errorResponse(400, "invalid_body", "Failed to read request body"),
    };
  }

  if (text.length > MAX_BODY_BYTES) {
    return {
      error: errorResponse(413, "payload_too_large", "Request body exceeds maximum size"),
    };
  }

  if (text.trim().length === 0) {
    return {
      error: errorResponse(400, "empty_body", "Request body must be a JSON object"),
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      error: errorResponse(400, "invalid_json", "Request body contains invalid JSON"),
    };
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      error: errorResponse(400, "invalid_json", "Request body must be a JSON object"),
    };
  }

  return { data: parsed as Record<string, unknown> };
}
