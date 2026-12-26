import { z } from "zod";
import { DISPLAY_NAME_MAX_LENGTH, ROOM_CODE_LENGTH } from "./constants.js";

/** Normalize and validate a display name per C3/C7. Returns null if invalid. */
export function normalizeDisplayName(raw: string): string | null {
  if (typeof raw !== "string") return null;
  if (/[\p{Cc}\p{Cf}]/u.test(raw)) return null;
  const normalized = raw.normalize("NFC").trim().replace(/ +/gu, " ");
  const length = Array.from(normalized).length;
  if (length < 1 || length > DISPLAY_NAME_MAX_LENGTH) return null;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} '._-]*$/u.test(normalized)) return null;
  return normalized;
}

export const DisplayNameSchema = z.string().transform((value, ctx) => {
  const normalized = normalizeDisplayName(value);
  if (normalized === null) {
    ctx.addIssue({ code: "custom", message: "Invalid display name" });
    return z.NEVER;
  }
  return normalized;
});

export const RoomCodeSchema = z
  .string()
  .transform((value) => value.trim().toUpperCase())
  .pipe(
    z
      .string()
      .length(ROOM_CODE_LENGTH)
      .regex(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]+$/, "Invalid room code"),
  );

/** Opaque server ids/options: player ids, vote ids, node ids, boon ids. */
export const IdSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9:_-]+$/);

export const COMMAND_SCHEMAS = {
  "room:create": z.strictObject({ name: DisplayNameSchema }),
  "room:join": z.strictObject({ code: RoomCodeSchema, name: DisplayNameSchema }),
  "room:leave": z.strictObject({}),
  "lobby:kick": z.strictObject({ playerId: IdSchema }),
  "game:start": z.strictObject({}),
  "vote:cast": z.strictObject({ voteId: IdSchema, option: IdSchema }),
  "map:enter": z.strictObject({}),
  "run:abandon": z.strictObject({}),
  "game:rematch": z.strictObject({}),
  "game:toLobby": z.strictObject({}),
} as const;

export type CommandSchemas = typeof COMMAND_SCHEMAS;
export type ClientCommandName = keyof CommandSchemas;

export type ClientCommand = {
  [K in ClientCommandName]: {
    name: K;
    payload: z.infer<CommandSchemas[K]>;
  };
}[ClientCommandName];

export const CLIENT_COMMAND_NAMES = Object.keys(COMMAND_SCHEMAS) as ClientCommandName[];

export function isClientCommandName(value: string): value is ClientCommandName {
  return Object.hasOwn(COMMAND_SCHEMAS, value);
}

export type CommandParseResult =
  | { ok: true; command: ClientCommand }
  | { ok: false; reason: "unknown-command" | "invalid-payload" };

export function parseClientCommand(name: string, payload: unknown): CommandParseResult {
  if (!isClientCommandName(name)) return { ok: false, reason: "unknown-command" };
  const schema = COMMAND_SCHEMAS[name];
  const parsed = schema.safeParse(payload);
  if (!parsed.success) return { ok: false, reason: "invalid-payload" };
  return { ok: true, command: { name, payload: parsed.data } as ClientCommand };
}
