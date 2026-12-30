import {
  COLORS,
  type Color,
  type GameFrame,
  type PlayerTuple,
  type RoomSnapshot,
  SYMBOLS,
  type SymbolName,
} from "@grouperer/protocol";

export function colorForActorId(actorId: number): Color {
  const index = (Math.max(1, Math.trunc(actorId)) - 1) % COLORS.length;
  return COLORS[index] ?? "teal";
}

export function symbolForActorId(actorId: number): SymbolName {
  const index = (Math.max(1, Math.trunc(actorId)) - 1) % SYMBOLS.length;
  return SYMBOLS[index] ?? "circle";
}

export function actorIdForColor(color: Color): number {
  const index = COLORS.indexOf(color);
  return index < 0 ? 1 : index + 1;
}

export function localActorId(snapshot: RoomSnapshot): number {
  const local = snapshot.players.find((player) => player.id === snapshot.you.playerId);
  return actorIdForColor(local?.color ?? "teal");
}

export function playerViewForActor(
  snapshot: RoomSnapshot,
  actorId: number,
): RoomSnapshot["players"][number] | undefined {
  const color = colorForActorId(actorId);
  return snapshot.players.find((player) => player.color === color);
}

export function findPlayerTuple(frame: GameFrame, actorId: number): PlayerTuple | undefined {
  return frame.p.find((tuple) => tuple[0] === actorId);
}
