import type { RoomSnapshot } from "@grouperer/protocol";
import { Canvas, useThree } from "@react-three/fiber";
import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { RoomSession } from "../net/roomSession.js";
import type { NetStore } from "../net/store.js";
import { Arena } from "./Arena.js";
import { computeCameraRig } from "./camera.js";
import { Entities } from "./Entities.js";
import { Players } from "./Players.js";

function CameraRig({
  halfW,
  halfD,
  session,
}: {
  readonly halfW: number;
  readonly halfD: number;
  readonly session: RoomSession;
}): null {
  const camera = useThree((state) => state.camera);
  const size = useThree((state) => state.size);
  const gl = useThree((state) => state.gl);

  useEffect(() => {
    const aspect = size.width / Math.max(1, size.height);
    const rig = computeCameraRig(halfW, halfD, aspect);
    camera.position.set(rig.position[0], rig.position[1], rig.position[2]);
    camera.lookAt(rig.target[0], rig.target[1], rig.target[2]);
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = rig.fov;
      camera.aspect = aspect;
      camera.near = rig.near;
      camera.far = rig.far;
      camera.updateProjectionMatrix();
    }
  }, [camera, halfD, halfW, size.height, size.width]);

  useEffect(() => {
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    session.setAimResolver(
      RoomSession.rayResolver(
        (clientX, clientY) => {
          const rect = gl.domElement.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return null;
          ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
          ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
          raycaster.setFromCamera(ndc, camera);
          return {
            origin: raycaster.ray.origin,
            direction: raycaster.ray.direction,
          };
        },
        { halfW, halfD },
      ),
    );
    return () => {
      session.setAimResolver(null);
    };
  }, [camera, gl, halfD, halfW, session]);

  return null;
}

export interface RoomCanvasProps {
  readonly snapshot: RoomSnapshot;
  readonly session: RoomSession;
  readonly store: NetStore;
}

export function RoomCanvas({
  snapshot,
  session,
  store,
}: RoomCanvasProps): React.JSX.Element | null {
  const scene = snapshot.roomScene;
  const initialRig = useMemo(
    () => computeCameraRig(scene?.halfW ?? 16, scene?.halfD ?? 12, 16 / 9),
    [scene?.halfD, scene?.halfW],
  );
  if (scene === undefined) return null;
  return (
    <Canvas
      dpr={[1, 1.75]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{
        fov: initialRig.fov,
        near: initialRig.near,
        far: initialRig.far,
        position: [initialRig.position[0], initialRig.position[1], initialRig.position[2]],
      }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
      }}
    >
      <color attach="background" args={["#070a0f"]} />
      <fog attach="fog" args={["#070a0f", 26, 90]} />
      <hemisphereLight args={["#9fb6d6", "#1b140e", 0.55]} />
      <ambientLight intensity={0.35} color="#cfe0ff" />
      <directionalLight position={[8, 16, 6]} intensity={1.1} color="#dbe7ff" />
      <directionalLight position={[-10, 10, -8]} intensity={0.35} color="#ffb347" />
      <CameraRig halfW={scene.halfW} halfD={scene.halfD} session={session} />
      <Arena scene={scene} />
      <Players snapshot={snapshot} session={session} store={store} />
      <Entities store={store} />
    </Canvas>
  );
}
