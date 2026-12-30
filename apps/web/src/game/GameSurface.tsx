import type { RoomSnapshot } from "@grouperer/protocol";

export interface GameSurfaceProps {
  readonly snapshot: RoomSnapshot;
}

/** Lazy-loaded room chunk entry. The R3F canvas is wired in F-047. */
export default function GameSurface({ snapshot }: GameSurfaceProps): React.JSX.Element {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-night-950 p-4 text-parchment-50">
      <p className="text-sm text-parchment-200">Preparing {snapshot.roomMeta?.title ?? "room"}…</p>
    </div>
  );
}
