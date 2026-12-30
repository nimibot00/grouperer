import type { Color, SymbolName } from "@grouperer/protocol";

export const COLOR_CLASS: Readonly<Record<Color, string>> = {
  teal: "bg-teal-400",
  coral: "bg-coral-400",
  gold: "bg-gold-400",
  violet: "bg-violet-400",
};

export const COLOR_TEXT_CLASS: Readonly<Record<Color, string>> = {
  teal: "text-teal-400",
  coral: "text-coral-400",
  gold: "text-gold-400",
  violet: "text-violet-400",
};

export const COLOR_STROKE: Readonly<Record<Color, string>> = {
  teal: "#4fd1c5",
  coral: "#ff7a6b",
  gold: "#f6c453",
  violet: "#b794f4",
};

export const COLOR_HEX: Readonly<Record<Color, string>> = {
  teal: "#4fd1c5",
  coral: "#ff7a6b",
  gold: "#f6c453",
  violet: "#b794f4",
};

const CLIP_PATHS: Readonly<Partial<Record<SymbolName, string>>> = {
  triangle: "polygon(50% 4%, 96% 92%, 4% 92%)",
  diamond: "polygon(50% 2%, 98% 50%, 50% 98%, 2% 50%)",
};

/** Distinct shape mark so player identity never relies on color alone (C9 section 7). */
export function SymbolMark({
  symbol,
  color,
  size = "md",
  label,
}: {
  readonly symbol: SymbolName;
  readonly color: Color;
  readonly size?: "sm" | "md" | "lg";
  readonly label?: string;
}): React.JSX.Element {
  const pixels = size === "sm" ? 12 : size === "lg" ? 28 : 18;
  const clipPath = CLIP_PATHS[symbol];
  const style: React.CSSProperties = {
    width: pixels,
    height: pixels,
    backgroundColor: COLOR_HEX[color],
    borderRadius: symbol === "circle" ? "9999px" : symbol === "square" ? "2px" : undefined,
    clipPath,
  };
  if (label !== undefined) {
    return <span className="inline-block shrink-0" role="img" aria-label={label} style={style} />;
  }
  return <span className="inline-block shrink-0" aria-hidden="true" style={style} />;
}
