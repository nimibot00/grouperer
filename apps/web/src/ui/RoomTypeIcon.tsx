import type { RoomType } from "@grouperer/protocol";

const TYPE_SYMBOL: Readonly<Record<RoomType, string>> = {
  attack: "⚔",
  defend: "🛡",
  puzzle: "✦",
  elite: "☠",
  boss: "♛",
};

const TYPE_LABEL: Readonly<Record<RoomType, string>> = {
  attack: "Attack",
  defend: "Defend",
  puzzle: "Puzzle",
  elite: "Elite",
  boss: "Boss",
};

export function roomTypeLabel(type: RoomType): string {
  return TYPE_LABEL[type];
}

export function roomTypeObjective(type: RoomType): string {
  switch (type) {
    case "attack":
      return "Clear all enemies in waves.";
    case "defend":
      return "Defend the Hearth from waves.";
    case "puzzle":
      return "Solve the room's puzzle as a team.";
    case "elite":
      return "Defeat the elite guardian.";
    case "boss":
      return "Defeat The Long Night.";
  }
}

/** Compact room-type icon with redundant label so meaning never relies on color. */
export function RoomTypeIcon({
  type,
  size = "md",
}: {
  readonly type: RoomType;
  readonly size?: "sm" | "md" | "lg";
}): React.JSX.Element {
  const pixels = size === "sm" ? 16 : size === "lg" ? 28 : 20;
  return (
    <span
      role="img"
      aria-label={`${TYPE_LABEL[type]} room icon`}
      className="inline-flex shrink-0 items-center justify-center leading-none"
      style={{ fontSize: pixels }}
    >
      {TYPE_SYMBOL[type]}
    </span>
  );
}
