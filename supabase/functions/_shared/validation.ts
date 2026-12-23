const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_REGEX.test(value.trim());
}

export function readOptionalString(
  obj: Record<string, unknown>,
  key: string,
  maxLength = 256,
): { value: string | null } | { error: string } {
  const raw = obj[key];
  if (raw === undefined || raw === null) return { value: null };
  if (typeof raw !== "string") return { error: `${key} must be a string` };
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { value: null };
  if (trimmed.length > maxLength) {
    return { error: `${key} exceeds maximum length of ${maxLength}` };
  }
  return { value: trimmed };
}

export function readRequiredString(
  obj: Record<string, unknown>,
  key: string,
  maxLength = 512,
): { value: string } | { error: string } {
  const raw = obj[key];
  if (typeof raw !== "string") return { error: `${key} is required and must be a string` };
  const trimmed = raw.trim();
  if (trimmed.length === 0) return { error: `${key} must not be empty` };
  if (trimmed.length > maxLength) {
    return { error: `${key} exceeds maximum length of ${maxLength}` };
  }
  return { value: trimmed };
}

export function readOptionalInt(
  obj: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): { value: number | null } | { error: string } {
  const raw = obj[key];
  if (raw === undefined || raw === null) return { value: null };
  if (typeof raw !== "number" || !Number.isInteger(raw)) {
    return { error: `${key} must be an integer` };
  }
  if (raw < min || raw > max) {
    return { error: `${key} must be between ${min} and ${max}` };
  }
  return { value: raw };
}

export function readOptionalBoolean(
  obj: Record<string, unknown>,
  key: string,
): { value: boolean | null } | { error: string } {
  const raw = obj[key];
  if (raw === undefined || raw === null) return { value: null };
  if (typeof raw !== "boolean") return { error: `${key} must be a boolean` };
  return { value: raw };
}
