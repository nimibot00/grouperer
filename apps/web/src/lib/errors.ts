import { DEFAULT_ERROR_MESSAGES, type ErrorCode } from "@grouperer/protocol";

const COPY_OVERRIDES: Partial<Record<ErrorCode, string>> = {
  ROOM_FULL: "That room already has four Grouperers.",
  RUN_IN_PROGRESS: "A run is already in progress — wait for the lobby.",
  VOTE_CLOSED: "",
  RATE_LIMITED: "Slow down a moment — reconnecting.",
  SESSION_REPLACED: "This session was opened in another tab.",
  SESSION_EXPIRED: "Your session has expired. Reload to start a new one.",
};

/** User-facing copy mapped from stable protocol error codes (C9 section 4). */
export function errorCopy(code: ErrorCode | string, fallback?: string): string {
  const override = COPY_OVERRIDES[code as ErrorCode];
  if (override !== undefined) return override;
  const known = DEFAULT_ERROR_MESSAGES[code as ErrorCode];
  if (known !== undefined) return known;
  return fallback ?? "Something went wrong. Please try again.";
}
