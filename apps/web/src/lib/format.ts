import type { BoonView } from "@grouperer/protocol";

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round((Number.isFinite(ms) ? ms : 0) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes)}:${String(seconds).padStart(2, "0")}`;
}

export function roomClearHealPct(boons: readonly BoonView[]): number {
  const boon = boons.find((item) => item.id === "second_helpings");
  const tier = boon === undefined ? 0 : Math.max(0, Math.min(2, Math.trunc(boon.tier)));
  return Math.round((0.15 + 0.12 * tier) * 100);
}

export function roomClearNote(boons: readonly BoonView[]): string {
  return `Standing Grouperers heal ${String(roomClearHealPct(boons))}% HP. Downed or out friends are back on their feet for the next room.`;
}
