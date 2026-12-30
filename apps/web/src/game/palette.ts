import type { Archetype, RoomScene } from "@grouperer/protocol";

type StaticCircleView = RoomScene["staticCircles"][number];

export const ARCHETYPE_FLOOR_COLOR: Readonly<Record<Archetype, string>> = {
  open: "#222b38",
  grove: "#1c3128",
  twin_lanes: "#28243a",
  ring: "#2b2820",
};

export const ARCHETYPE_ACCENT_COLOR: Readonly<Record<Archetype, string>> = {
  open: "#3d5370",
  grove: "#3c6b4f",
  twin_lanes: "#5a4a86",
  ring: "#6b5a36",
};

export const STATIC_PROP_COLOR: Readonly<Record<StaticCircleView["kind"], string>> = {
  pillar: "#39475c",
  hearth: "#6b3f2b",
  obelisk: "#3a3f63",
  brazier: "#5b3c22",
};

export const ENEMY_KIND_COLOR: Readonly<Record<number, string>> = {
  1: "#6e8f5e",
  2: "#8f7a5e",
  3: "#5e7a8f",
  4: "#7a6b5e",
  5: "#b0533f",
  6: "#b0803f",
  7: "#7c3f9e",
};

export const PROJECTILE_COLOR: Readonly<Record<number, string>> = {
  1: "#8fd05e",
  2: "#e0a84f",
  3: "#c46be8",
};
