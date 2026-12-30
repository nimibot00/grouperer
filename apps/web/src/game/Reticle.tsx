import type { RoomSnapshot } from "@grouperer/protocol";
import { PLAYER_FLAG_BITS, PLAYER_STATUS_CODES } from "@grouperer/protocol";
import { useFrame } from "@react-three/fiber";
import { useRef } from "react";
import type * as THREE from "three";
import { findPlayerTuple, localActorId } from "../lib/players.js";
import type { RoomSession } from "../net/roomSession.js";
import type { NetStore } from "../net/store.js";

const DASH_COOLDOWN_TICKS = 44;

/** Ground crosshair at the projected aim point plus local dash cooldown ring (C9 section 2). */
export function Reticle({
  snapshot,
  session,
  store,
}: {
  readonly snapshot: RoomSnapshot;
  readonly session: RoomSession;
  readonly store: NetStore;
}): React.JSX.Element {
  const reticleRef = useRef<THREE.Group | null>(null);
  const dashRef = useRef<THREE.Mesh | null>(null);
  const localId = localActorId(snapshot);

  useFrame((state) => {
    const reticle = reticleRef.current;
    const dash = dashRef.current;
    if (reticle === null || dash === null) return;
    const predicted = session.sampler.getPredictedState();
    const latest = store.getLatestFrame();
    const tuple = latest === null ? undefined : findPlayerTuple(latest, localId);
    const status = tuple?.[7] ?? PLAYER_STATUS_CODES.up;
    if (predicted === null || status === PLAYER_STATUS_CODES.out) {
      reticle.visible = false;
      dash.visible = false;
      return;
    }
    const canAct = status === PLAYER_STATUS_CODES.up;
    const aimPoint = session.controller.getAimPoint();
    reticle.visible = canAct;
    reticle.position.set(aimPoint.x, 0.09, aimPoint.z);
    reticle.rotation.y = state.clock.elapsedTime * 0.8;

    const offset = session.sampler.getRenderOffset();
    const cooldown = tuple?.[9] ?? predicted.dashCooldownTicks;
    const remaining = Math.max(0, Math.min(1, cooldown / DASH_COOLDOWN_TICKS));
    dash.visible = canAct && cooldown > 0;
    dash.position.set(predicted.x + offset.x, 0.06, predicted.z + offset.z);
    dash.scale.setScalar(0.55 + 0.45 * (1 - remaining));
    dash.rotation.z = state.clock.elapsedTime * 2;
    const dashing = ((tuple?.[8] ?? 0) & PLAYER_FLAG_BITS.dashing) !== 0;
    reticle.scale.setScalar(dashing ? 1.25 : 1);
  });

  return (
    <group>
      <group ref={reticleRef}>
        <mesh rotation-x={-Math.PI / 2}>
          <torusGeometry args={[0.34, 0.035, 6, 24]} />
          <meshBasicMaterial color="#ffe6a3" toneMapped={false} />
        </mesh>
        <mesh rotation-x={-Math.PI / 2}>
          <circleGeometry args={[0.06, 10]} />
          <meshBasicMaterial color="#ffffff" toneMapped={false} />
        </mesh>
        <mesh position={[0, 0, 0.48]}>
          <boxGeometry args={[0.05, 0.05, 0.18]} />
          <meshBasicMaterial color="#ffd27a" toneMapped={false} />
        </mesh>
        <mesh position={[0, 0, -0.48]}>
          <boxGeometry args={[0.05, 0.05, 0.18]} />
          <meshBasicMaterial color="#ffd27a" toneMapped={false} />
        </mesh>
        <mesh position={[0.48, 0, 0]} rotation-y={Math.PI / 2}>
          <boxGeometry args={[0.05, 0.05, 0.18]} />
          <meshBasicMaterial color="#ffd27a" toneMapped={false} />
        </mesh>
        <mesh position={[-0.48, 0, 0]} rotation-y={Math.PI / 2}>
          <boxGeometry args={[0.05, 0.05, 0.18]} />
          <meshBasicMaterial color="#ffd27a" toneMapped={false} />
        </mesh>
      </group>
      <mesh ref={dashRef} rotation-x={-Math.PI / 2} visible={false}>
        <ringGeometry args={[0.72, 0.84, 28]} />
        <meshBasicMaterial color="#4fd1c5" transparent opacity={0.85} side={2} toneMapped={false} />
      </mesh>
    </group>
  );
}
