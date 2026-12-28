/** Normalize an allowed origin value to its exact serialized origin, or null if invalid. */
export function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username.length > 0 || url.password.length > 0) return null;
  if (url.pathname !== "/" && url.pathname !== "") return null;
  if (url.search.length > 0 || url.hash.length > 0) return null;
  return url.origin;
}

/**
 * Exact Origin allowlist check (C7 section 1, SEC-CSWSH-01). Missing, `null`, or
 * unparseable origins never match; wildcard origins are not supported.
 */
export function isOriginAllowed(
  originHeader: string | string[] | undefined,
  allowedOrigins: readonly string[],
): boolean {
  if (typeof originHeader !== "string" || originHeader.length === 0) return false;
  if (originHeader === "null") return false;
  const normalized = normalizeOrigin(originHeader);
  if (normalized === null) return false;
  return allowedOrigins.includes(normalized);
}
