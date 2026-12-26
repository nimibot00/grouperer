/** Internal authoritative gameplay events. Stamped with tick and mapped to protocol tuples by the frame builder. */
export type GameEvent =
  | {
      readonly type: "bonk";
      readonly playerId: number;
      readonly otherId: number;
      readonly x: number;
      readonly z: number;
    }
  | { readonly type: "wall_bonk"; readonly playerId: number }
  | {
      readonly type: "shove";
      readonly playerId: number;
      readonly enemyId: number;
      readonly damage: number;
      readonly speed: number;
      readonly launched: boolean;
      readonly x: number;
      readonly z: number;
    }
  | {
      readonly type: "launch";
      readonly playerId: number;
      readonly enemyId: number;
      readonly speed: number;
    }
  | {
      readonly type: "pinball_hit";
      readonly launchedBy: number;
      readonly attackerId: number;
      readonly victimId: number;
      readonly damage: number;
      readonly x: number;
      readonly z: number;
    }
  | {
      readonly type: "kill";
      readonly killerId: number;
      readonly enemyId: number;
      readonly x: number;
      readonly z: number;
    };
