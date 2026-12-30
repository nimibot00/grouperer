import type { RoomSnapshot, SymbolName } from "@grouperer/protocol";
import { PLAYER_FLAG_BITS, PLAYER_STATUS_CODES } from "@grouperer/protocol";
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type * as THREE from "three";
import { colorForActorId, localActorId, symbolForActorId } from "../lib/players.js";
import { createSampledState, type SampledState } from "../net/interpolation.js";
import type { RoomSession } from "../net/roomSession.js";
import type { NetStore } from "../net/store.js";
import { COLOR_HEX } from "../ui/SymbolMark.js";

const SLOTS = [1, 2, 3, 4] as const;

function SymbolMesh({
  symbol,
  color,
}: {
  readonly symbol: SymbolName;
  readonly color: string;
}): React.JSX.Element {
  if (symbol === "circle") {
    return (
      <mesh position={[0, 2.05, 0]}>
        <torusGeometry args={[0.14, 0.045, 6, 12]} />
        <meshBasicMaterial color={color} />
      </mesh>
    );
  }
  if (symbol === "triangle") {
    return (
      <mesh position={[0, 2.05, 0]}>
        <coneGeometry args={[0.15, 0.26, 3]} />
        <meshBasicMaterial color={color} />
      </mesh>
    );
  }
  if (symbol === "diamond") {
    return (
      <mesh position={[0, 2.05, 0]}>
        <octahedronGeometry args={[0.15]} />
        <meshBasicMaterial color={color} />
      </mesh>
    );
  }
  return (
    <mesh position={[0, 2.05, 0]}>
      <boxGeometry args={[0.2, 0.2, 0.2]} />
      <meshBasicMaterial color={color} />
    </mesh>
  );
}

function findSampledPlayer(sampled: SampledState, actorId: number) {
  for (let index = 0; index < sampled.playerCount; index += 1) {
    const player = sampled.players[index];
    if (player !== undefined && player.id === actorId) return player;
  }
  return undefined;
}

function PlayerSlot({
  color,
  symbol,
}: {
  readonly color: string;
  readonly symbol: SymbolName;
}): React.JSX.Element {
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.02, 0]}>
        <circleGeometry args={[0.48, 16]} />
        <meshBasicMaterial color="#000000" transparent opacity={0.32} />
      </mesh>
      <mesh position={[0, 0.93, 0]}>
        <capsuleGeometry args={[0.4, 0.85, 4, 10]} />
        <meshStandardMaterial
          color={color}
          roughness={0.7}
          emissive={color}
          emissiveIntensity={0.12}
        />
      </mesh>
      <SymbolMesh symbol={symbol} color={color} />
      <group position={[0, 0, 0]}>
        <mesh position={[0.52, 0.95, 0]}>
          <sphereGeometry args={[0.13, 10, 8]} />
          <meshBasicMaterial color="#ffd27a" />
        </mesh>
        <mesh position={[0.52, 0.95, 0]} scale={[1.9, 1.9, 1.9]}>
          <sphereGeometry args={[0.13, 10, 8]} />
          <meshBasicMaterial color="#ffb347" transparent opacity={0.18} />
        </mesh>
      </group>
    </group>
  );
}

export function Players({
  snapshot,
  session,
  store,
}: {
  readonly snapshot: RoomSnapshot;
  readonly session: RoomSession;
  readonly store: NetStore;
}): React.JSX.Element {
  const roots = useRef<Array<THREE.Group | null>>([]);
  const rigs = useRef<Array<THREE.Group | null>>([]);
  const sampledRef = useRef<SampledState | null>(null);
  if (sampledRef.current === null) sampledRef.current = createSampledState();
  const sampledPool = sampledRef.current;
  const localId = localActorId(snapshot);

  useFrame((state) => {
    const sampled = sampledPool;
    const buffer = store.getFrameBuffer();
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    const hasSample = buffer.sample(nowMs, sampled);
    const predicted = session.sampler.getPredictedState();
    const offset = session.sampler.getRenderOffset();
    const time = state.clock.elapsedTime;

    for (const actorId of SLOTS) {
      const slotIndex = actorId - 1;
      const root = roots.current[slotIndex];
      if (root === undefined || root === null) continue;
      const sampledPlayer = hasSample ? findSampledPlayer(sampled, actorId) : undefined;
      const isLocal = actorId === localId && predicted !== null;
      if (!isLocal && sampledPlayer === undefined) {
        root.visible = false;
        continue;
      }
      const status = sampledPlayer?.status ?? PLAYER_STATUS_CODES.up;
      if (status === PLAYER_STATUS_CODES.out) {
        root.visible = false;
        continue;
      }
      root.visible = true;
      const x = isLocal ? predicted.x + offset.x : (sampledPlayer?.x ?? 0);
      const z = isLocal ? predicted.z + offset.z : (sampledPlayer?.z ?? 0);
      const aimX = isLocal ? predicted.facingX : (sampledPlayer?.aimX ?? 0);
      const aimZ = isLocal ? predicted.facingZ : (sampledPlayer?.aimZ ?? -1);
      const dashing = ((sampledPlayer?.flags ?? 0) & PLAYER_FLAG_BITS.dashing) !== 0;
      if (status === PLAYER_STATUS_CODES.down) {
        root.position.set(x, 0.24, z);
        root.rotation.z = 1.15;
        root.rotation.y = 0;
        root.scale.set(1, 1, 1);
      } else {
        const bob = Math.sin(time * 4.2 + actorId * 1.7) * 0.045;
        root.position.set(x, bob, z);
        root.rotation.z = 0;
        root.rotation.y = 0;
        root.scale.set(dashing ? 1.08 : 1, dashing ? 0.88 : 1, dashing ? 1.08 : 1);
      }
      const rig = rigs.current[slotIndex];
      if (rig !== undefined && rig !== null) {
        rig.rotation.y = Math.atan2(aimX, aimZ);
      }
    }
  });

  return (
    <group>
      {SLOTS.map((actorId) => {
        const slotIndex = actorId - 1;
        const colorHex = COLOR_HEX[colorForActorId(actorId)];
        const symbol = symbolForActorId(actorId);
        return (
          <group
            key={actorId}
            ref={(value) => {
              roots.current[slotIndex] = value;
            }}
          >
            <group
              ref={(value) => {
                rigs.current[slotIndex] = value;
              }}
            >
              <PlayerSlot color={colorHex} symbol={symbol} />
            </group>
          </group>
        );
      })}
    </group>
  );
}
