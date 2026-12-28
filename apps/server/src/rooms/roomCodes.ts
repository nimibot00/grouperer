import { randomInt } from "node:crypto";
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "@grouperer/protocol";

export function generateRoomCode(): string {
  let code = "";
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)] ?? "A";
  }
  return code;
}

/** Generate a collision-free room code using the CSPRNG alphabet. */
export function generateUniqueRoomCode(
  exists: (code: string) => boolean,
  maxAttempts = 100,
): string {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const code = generateRoomCode();
    if (!exists(code)) return code;
  }
  throw new Error("unable to allocate a unique room code");
}
