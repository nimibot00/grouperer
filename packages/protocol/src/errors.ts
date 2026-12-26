import { z } from "zod";

export const ERROR_CODES = [
  "UNAUTHENTICATED",
  "SESSION_EXPIRED",
  "SESSION_REPLACED",
  "RATE_LIMITED",
  "PAYLOAD_TOO_LARGE",
  "NAME_INVALID",
  "NAME_TAKEN",
  "ROOM_NOT_FOUND",
  "ROOM_FULL",
  "ALREADY_IN_ROOM",
  "NOT_IN_ROOM",
  "NOT_HOST",
  "RUN_IN_PROGRESS",
  "INVALID_PHASE",
  "INVALID_STATE",
  "INVALID_OPTION",
  "VOTE_CLOSED",
  "NOTHING_TO_DO",
  "UNSUPPORTED_TRANSPORT",
  "INTERNAL_ERROR",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const DEFAULT_ERROR_MESSAGES: Readonly<Record<ErrorCode, string>> = {
  UNAUTHENTICATED: "A valid session is required.",
  SESSION_EXPIRED: "Your session has expired. Reload to start a new one.",
  SESSION_REPLACED: "This session was opened in another tab.",
  RATE_LIMITED: "Slow down a moment and try again.",
  PAYLOAD_TOO_LARGE: "That message is too large.",
  NAME_INVALID: "That display name is not valid.",
  NAME_TAKEN: "That display name is already in use in this room.",
  ROOM_NOT_FOUND: "That room code does not exist.",
  ROOM_FULL: "That room already has four Grouperers.",
  ALREADY_IN_ROOM: "You are already in a room.",
  NOT_IN_ROOM: "You are not in that room.",
  NOT_HOST: "Only the host can do that.",
  RUN_IN_PROGRESS: "A run is already in progress.",
  INVALID_PHASE: "That action is not available right now.",
  INVALID_STATE: "The room is not in a valid state for that action.",
  INVALID_OPTION: "That option is not available.",
  VOTE_CLOSED: "That vote is already closed.",
  NOTHING_TO_DO: "There is nothing to do right now.",
  UNSUPPORTED_TRANSPORT: "Only WebSocket connections are supported.",
  INTERNAL_ERROR: "Something went wrong on the server.",
};

export const ProtocolErrorSchema = z.strictObject({
  code: z.enum(ERROR_CODES),
  message: z.string().min(1).max(200),
});

export type ProtocolError = z.infer<typeof ProtocolErrorSchema>;

export type Ack<T = undefined> = { ok: true; data?: T } | { ok: false; error: ProtocolError };

export const AckSchema = z.discriminatedUnion("ok", [
  z.strictObject({ ok: z.literal(true), data: z.unknown().optional() }),
  z.strictObject({ ok: z.literal(false), error: ProtocolErrorSchema }),
]);

export function errorPayload(code: ErrorCode, message?: string): ProtocolError {
  return { code, message: message ?? DEFAULT_ERROR_MESSAGES[code] };
}

export function fail(code: ErrorCode, message?: string): { ok: false; error: ProtocolError } {
  return { ok: false, error: errorPayload(code, message) };
}

export function ok<T>(data?: T): { ok: true; data?: T } {
  return data === undefined ? { ok: true } : { ok: true, data };
}
