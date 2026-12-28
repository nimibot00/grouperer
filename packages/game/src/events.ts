import type { GlyphId } from "@grouperer/protocol";
import type { ActorKind } from "./actors.js";

/** Internal authoritative gameplay events (mapped to wire codes in content/events.ts). */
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
      readonly type: "beam";
      readonly shooterId: number;
      readonly beamIndex: number;
      readonly fromX: number;
      readonly fromZ: number;
      readonly toX: number;
      readonly toZ: number;
      readonly hits: readonly {
        readonly enemyId: number;
        readonly x: number;
        readonly z: number;
      }[];
      readonly allyHits: readonly {
        readonly targetId: number;
        readonly x: number;
        readonly z: number;
      }[];
      readonly blocked: boolean;
    }
  | {
      readonly type: "hit";
      readonly shooterId: number;
      readonly targetId: number;
      readonly damage: number;
      readonly source: "beam" | "ally_beam";
      readonly x: number;
      readonly z: number;
      /** Doorstop absorption credited to the target player (internal only). */
      readonly doorstopBlocked?: number;
    }
  | {
      readonly type: "melee_hit";
      readonly enemyId: number;
      readonly targetId: number;
      readonly damage: number;
      readonly x: number;
      readonly z: number;
      readonly doorstopBlocked?: number;
    }
  | {
      readonly type: "slam_telegraph";
      readonly enemyId: number;
      readonly x: number;
      readonly z: number;
      readonly radius: number;
      readonly endTick: number;
    }
  | {
      readonly type: "slam_impact";
      readonly enemyId: number;
      readonly x: number;
      readonly z: number;
      readonly radius: number;
      readonly playerIds: readonly number[];
      readonly hearthHit: boolean;
      readonly doorstopBlockedByPlayer?: Readonly<Record<number, number>>;
    }
  | {
      readonly type: "charge_telegraph";
      readonly enemyId: number;
      readonly fromX: number;
      readonly fromZ: number;
      readonly toX: number;
      readonly toZ: number;
      readonly width: number;
    }
  | {
      readonly type: "charge_impact";
      readonly enemyId: number;
      readonly x: number;
      readonly z: number;
      readonly hitPlayerId: number | null;
      readonly stunned: boolean;
    }
  | {
      readonly type: "charge_stun";
      readonly enemyId: number;
      readonly x: number;
      readonly z: number;
      readonly durationTicks: number;
    }
  | {
      readonly type: "roller_ring";
      readonly enemyId: number;
      readonly x: number;
      readonly z: number;
      readonly orbCount: number;
    }
  | {
      readonly type: "boss_stomp_telegraph";
      readonly enemyId: number;
      readonly x: number;
      readonly z: number;
      readonly radius: number;
      readonly endTick: number;
    }
  | {
      readonly type: "boss_stomp_impact";
      readonly enemyId: number;
      readonly x: number;
      readonly z: number;
      readonly radius: number;
      readonly playerIds: readonly number[];
    }
  | {
      readonly type: "boss_volley";
      readonly enemyId: number;
      readonly x: number;
      readonly z: number;
      readonly orbCount: number;
      readonly targetX: number;
      readonly targetZ: number;
    }
  | {
      readonly type: "boss_shockwave_telegraph";
      readonly enemyId: number;
      readonly x: number;
      readonly z: number;
      readonly startRadius: number;
      readonly endRadius: number;
      readonly endTick: number;
    }
  | {
      readonly type: "boss_shockwave_tick";
      readonly enemyId: number;
      readonly x: number;
      readonly z: number;
      readonly radius: number;
      readonly playerIds: readonly number[];
    }
  | {
      readonly type: "boss_summon";
      readonly enemyId: number;
      readonly portal: number;
      readonly x: number;
      readonly z: number;
      readonly count: number;
      readonly waveIndex: number;
      readonly endTick: number;
    }
  | {
      readonly type: "boss_phase";
      readonly enemyId: number;
      readonly phase: 1 | 2 | 3;
      readonly x: number;
      readonly z: number;
    }
  | {
      readonly type: "boss_death";
      readonly enemyId: number;
      readonly x: number;
      readonly z: number;
    }
  | {
      readonly type: "hearth_damage";
      readonly amount: number;
      readonly hp: number;
      readonly x: number;
      readonly z: number;
      readonly source: "gloomling" | "skitter" | "bulwark" | "orb";
    }
  | {
      readonly type: "orb_spawn";
      readonly projectileId: number;
      readonly ownerId: number;
      readonly kind: "spitter" | "roller" | "boss";
      readonly x: number;
      readonly z: number;
      readonly vx: number;
      readonly vz: number;
      readonly ttlTicks: number;
    }
  | {
      readonly type: "orb_hit_player";
      readonly projectileId: number;
      readonly ownerId: number;
      readonly targetId: number;
      readonly damage: number;
      readonly x: number;
      readonly z: number;
      readonly doorstopBlocked?: number;
    }
  | {
      readonly type: "orb_blocked";
      readonly projectileId: number;
      readonly ownerId: number;
      readonly targetId: number;
      readonly x: number;
      readonly z: number;
    }
  | {
      readonly type: "orb_hit_hearth";
      readonly projectileId: number;
      readonly ownerId: number;
      readonly damage: number;
      readonly x: number;
      readonly z: number;
    }
  | {
      readonly type: "orb_hit_world";
      readonly projectileId: number;
      readonly ownerId: number;
      readonly x: number;
      readonly z: number;
    }
  | {
      readonly type: "spawn_telegraph";
      readonly portal: number;
      readonly x: number;
      readonly z: number;
      readonly endTick: number;
      readonly count: number;
    }
  | {
      readonly type: "spawn";
      readonly enemyId: number;
      readonly kind: ActorKind;
      readonly x: number;
      readonly z: number;
      readonly portal: number;
    }
  | { readonly type: "wave_start"; readonly waveIndex: number; readonly wavesTotal: number }
  | {
      readonly type: "dash";
      readonly playerId: number;
      readonly x: number;
      readonly z: number;
      readonly dirX: number;
      readonly dirZ: number;
    }
  | { readonly type: "downed"; readonly playerId: number; readonly x: number; readonly z: number }
  | { readonly type: "out"; readonly playerId: number; readonly x: number; readonly z: number }
  | { readonly type: "room_clear"; readonly roomType: string; readonly tick: number }
  | { readonly type: "room_failed"; readonly reason: string; readonly tick: number }
  | { readonly type: "rune_pad_complete"; readonly padIndex: number; readonly glyph: GlyphId }
  | { readonly type: "rune_error"; readonly padIndex: number; readonly glyph: GlyphId }
  | { readonly type: "rune_solved"; readonly padsLit: number }
  | {
      readonly type: "ember_pickup";
      readonly emberId: number;
      readonly playerId: number;
      readonly x: number;
      readonly z: number;
    }
  | {
      readonly type: "ember_drop";
      readonly emberId: number;
      readonly playerId: number;
      readonly x: number;
      readonly z: number;
      readonly dirX: number;
      readonly dirZ: number;
    }
  | {
      readonly type: "ember_roll";
      readonly emberId: number;
      readonly x: number;
      readonly z: number;
      readonly dirX: number;
      readonly dirZ: number;
      readonly distance: number;
    }
  | {
      readonly type: "ember_deposit";
      readonly emberId: number;
      readonly socketId: number;
      readonly playerId: number;
      readonly x: number;
      readonly z: number;
    }
  | {
      readonly type: "ember_wrong_socket";
      readonly emberId: number;
      readonly socketId: number;
      readonly playerId: number;
      readonly x: number;
      readonly z: number;
    }
  | {
      readonly type: "revive_complete";
      readonly reviverId: number;
      readonly targetId: number;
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
