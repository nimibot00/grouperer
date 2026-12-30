import type { ErrorCode } from "@grouperer/protocol";
import { AckSchema } from "@grouperer/protocol";

export class SessionRequestError extends Error {
  readonly code: ErrorCode | "NETWORK_ERROR";

  constructor(code: ErrorCode | "NETWORK_ERROR", message: string) {
    super(message);
    this.name = "SessionRequestError";
    this.code = code;
  }
}

/** Create or refresh the anonymous session cookie via `POST /api/session`. */
export async function ensureSession(fetchImpl: typeof fetch = fetch): Promise<void> {
  let response: Response;
  try {
    response = await fetchImpl("/api/session", {
      method: "POST",
      credentials: "same-origin",
      headers: { Accept: "application/json" },
    });
  } catch {
    throw new SessionRequestError("NETWORK_ERROR", "Could not reach the server.");
  }
  if (response.ok) return;
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const parsed = AckSchema.safeParse(body);
  if (parsed.success && !parsed.data.ok) {
    throw new SessionRequestError(parsed.data.error.code, parsed.data.error.message);
  }
  if (response.status === 429) {
    throw new SessionRequestError("RATE_LIMITED", "Slow down a moment and try again.");
  }
  throw new SessionRequestError("INTERNAL_ERROR", "Could not start a session.");
}
