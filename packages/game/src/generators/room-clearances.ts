/**
 * C5 §3 layout/puzzle clearance constants shared by the layout generator, fallback
 * builder, and validator.
 */
export const HEARTH_ANCHOR_RADIUS = 3.5;
export const OBELISK_ANCHOR_RADIUS = 2.5;
export const BRAZIER_ANCHOR_RADIUS = 2.5;
export const ANCHOR_BOUNDS_MARGIN = 4.0;

export const PORTAL_INSET = 2.2;
export const PORTAL_ALONG_FRACTION = 0.4;
export const PORTAL_SPAWN_CLEARANCE = 3.5;
export const PORTAL_PROP_CLEARANCE = 2.5;
export const PORTAL_BOUNDS_CLEARANCE = 1.5;

export const PILLAR_WALL_CLEARANCE = 2.0;
export const PILLAR_PILLAR_GAP = 2.4;
export const PILLAR_PROP_GAP = 2.4;
export const PILLAR_SPAWN_GAP = 1.6;
export const PILLAR_PORTAL_GAP = 2.5;

export const RUNE_PAD_MARGIN = 1.5;
export const RUNE_PAD_SPAWN_CLEARANCE = 2.5;
export const RUNE_PAD_PORTAL_CLEARANCE = 2.0;
export const RUNE_PAD_STATIC_EDGE_CLEARANCE = 1.5;
export const RUNE_PAD_SPACING = 4.0;

export const EMBER_SOCKET_MARGIN = 1.5;
export const EMBER_SOCKET_BRAZIER_CLEARANCE = 6.0;
export const EMBER_SOCKET_SPACING = 3.5;
export const EMBER_SOCKET_STATIC_EDGE_CLEARANCE = 2.0;
export const EMBER_SOCKET_SPAWN_CLEARANCE = 2.0;
export const EMBER_SOCKET_PORTAL_CLEARANCE = 2.0;

export function roomLayoutClearances() {
  return {
    portalInset: PORTAL_INSET,
    portalAlongFraction: PORTAL_ALONG_FRACTION,
    portalSpawnClearance: PORTAL_SPAWN_CLEARANCE,
    portalPropClearance: PORTAL_PROP_CLEARANCE,
    portalBoundsClearance: PORTAL_BOUNDS_CLEARANCE,
    pillarWallClearance: PILLAR_WALL_CLEARANCE,
    pillarPillarGap: PILLAR_PILLAR_GAP,
    pillarPropGap: PILLAR_PROP_GAP,
    pillarSpawnGap: PILLAR_SPAWN_GAP,
    pillarPortalGap: PILLAR_PORTAL_GAP,
    runePadMargin: RUNE_PAD_MARGIN,
    runePadSpawnClearance: RUNE_PAD_SPAWN_CLEARANCE,
    runePadPortalClearance: RUNE_PAD_PORTAL_CLEARANCE,
    runePadStaticEdgeClearance: RUNE_PAD_STATIC_EDGE_CLEARANCE,
    runePadSpacing: RUNE_PAD_SPACING,
    emberSocketMargin: EMBER_SOCKET_MARGIN,
    emberSocketBrazierClearance: EMBER_SOCKET_BRAZIER_CLEARANCE,
    emberSocketSpacing: EMBER_SOCKET_SPACING,
    emberSocketStaticEdgeClearance: EMBER_SOCKET_STATIC_EDGE_CLEARANCE,
    emberSocketSpawnClearance: EMBER_SOCKET_SPAWN_CLEARANCE,
    emberSocketPortalClearance: EMBER_SOCKET_PORTAL_CLEARANCE,
    hearthAnchorRadius: HEARTH_ANCHOR_RADIUS,
    obeliskAnchorRadius: OBELISK_ANCHOR_RADIUS,
    brazierAnchorRadius: BRAZIER_ANCHOR_RADIUS,
    anchorBoundsMargin: ANCHOR_BOUNDS_MARGIN,
  } as const;
}
