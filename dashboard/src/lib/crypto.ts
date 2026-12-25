const encoder = new TextEncoder();

export function generateEnrollmentToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

export function hexSha256ToBase64Url(hex: string): string {
  // Convert 64-char hex string to raw bytes (32 bytes)
  const bytes = new Uint8Array(hex.match(/.{2}/g)!.map((byte) => parseInt(byte, 16)));
  // Encode as URL-safe Base64 and strip trailing padding
  const binary = String.fromCharCode.apply(null, Array.from(bytes));
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const SHA256_REGEX = /^[0-9a-f]{64}$/i;
export const HTTPS_URL_REGEX = /^https:\/\/.+/i;
