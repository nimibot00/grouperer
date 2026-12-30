import type { RoomScene } from "@grouperer/protocol";
import { useMemo } from "react";
import { ARCHETYPE_ACCENT_COLOR, ARCHETYPE_FLOOR_COLOR, STATIC_PROP_COLOR } from "./palette.js";

type StaticCircleView = RoomScene["staticCircles"][number];

function StaticProp({ circle }: { readonly circle: StaticCircleView }): React.JSX.Element {
  const color = STATIC_PROP_COLOR[circle.kind];
  if (circle.kind === "pillar") {
    return (
      <mesh position={[circle.x, 1.2, circle.z]} castShadow={false} receiveShadow={false}>
        <cylinderGeometry args={[circle.r, circle.r * 1.08, 2.4, 10]} />
        <meshStandardMaterial color={color} roughness={0.9} metalness={0.05} />
      </mesh>
    );
  }
  if (circle.kind === "hearth") {
    return (
      <group position={[circle.x, 0, circle.z]}>
        <mesh position={[0, 0.35, 0]}>
          <cylinderGeometry args={[circle.r, circle.r * 1.1, 0.7, 16]} />
          <meshStandardMaterial color={color} roughness={0.85} />
        </mesh>
        <mesh position={[0, 1.1, 0]}>
          <icosahedronGeometry args={[circle.r * 0.45, 1]} />
          <meshStandardMaterial
            color="#ff8a5b"
            emissive="#ff6a2b"
            emissiveIntensity={1.7}
            roughness={0.4}
          />
        </mesh>
        <pointLight position={[0, 1.8, 0]} color="#ff9a5c" intensity={2.2} distance={10} />
      </group>
    );
  }
  if (circle.kind === "obelisk") {
    return (
      <group position={[circle.x, 0, circle.z]}>
        <mesh position={[0, 1.1, 0]}>
          <cylinderGeometry args={[circle.r * 0.45, circle.r, 2.2, 4]} />
          <meshStandardMaterial color={color} roughness={0.7} metalness={0.2} />
        </mesh>
        <mesh position={[0, 2.25, 0]}>
          <octahedronGeometry args={[circle.r * 0.35]} />
          <meshStandardMaterial
            color="#b794f4"
            emissive="#7c5cd6"
            emissiveIntensity={1.4}
            roughness={0.3}
          />
        </mesh>
      </group>
    );
  }
  return (
    <group position={[circle.x, 0, circle.z]}>
      <mesh position={[0, 0.45, 0]}>
        <cylinderGeometry args={[circle.r * 0.75, circle.r * 0.35, 0.9, 8]} />
        <meshStandardMaterial color={color} roughness={0.85} />
      </mesh>
      <mesh position={[0, 0.95, 0]}>
        <sphereGeometry args={[circle.r * 0.35, 10, 8]} />
        <meshStandardMaterial
          color="#ffb347"
          emissive="#f08a24"
          emissiveIntensity={1.5}
          roughness={0.4}
        />
      </mesh>
      <pointLight position={[0, 1.4, 0]} color="#ffb347" intensity={1.5} distance={7} />
    </group>
  );
}

function ArchetypeFloorDetail({
  archetype,
  halfW,
  halfD,
}: {
  readonly archetype: RoomScene["archetype"];
  readonly halfW: number;
  readonly halfD: number;
}): React.JSX.Element {
  const accent = ARCHETYPE_ACCENT_COLOR[archetype];
  if (archetype === "twin_lanes") {
    return (
      <group position={[0, 0.02, 0]}>
        <mesh rotation-x={-Math.PI / 2} position={[-halfW * 0.45, 0, 0]}>
          <planeGeometry args={[halfW * 0.16, halfD * 1.8]} />
          <meshBasicMaterial color={accent} transparent opacity={0.35} />
        </mesh>
        <mesh rotation-x={-Math.PI / 2} position={[halfW * 0.45, 0, 0]}>
          <planeGeometry args={[halfW * 0.16, halfD * 1.8]} />
          <meshBasicMaterial color={accent} transparent opacity={0.35} />
        </mesh>
      </group>
    );
  }
  if (archetype === "grove") {
    return (
      <group position={[0, 0.02, 0]}>
        <mesh rotation-x={-Math.PI / 2} position={[-halfW * 0.4, 0, halfD * 0.25]}>
          <circleGeometry args={[Math.min(halfW, halfD) * 0.35, 20]} />
          <meshBasicMaterial color={accent} transparent opacity={0.25} />
        </mesh>
        <mesh rotation-x={-Math.PI / 2} position={[halfW * 0.42, 0, -halfD * 0.3]}>
          <circleGeometry args={[Math.min(halfW, halfD) * 0.3, 20]} />
          <meshBasicMaterial color={accent} transparent opacity={0.22} />
        </mesh>
      </group>
    );
  }
  if (archetype === "ring") {
    return (
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.02, 0]}>
        <ringGeometry args={[Math.min(halfW, halfD) * 0.45, Math.min(halfW, halfD) * 0.55, 32]} />
        <meshBasicMaterial color={accent} transparent opacity={0.3} />
      </mesh>
    );
  }
  return (
    <mesh rotation-x={-Math.PI / 2} position={[0, 0.02, 0]}>
      <ringGeometry args={[Math.min(halfW, halfD) * 0.22, Math.min(halfW, halfD) * 0.27, 26]} />
      <meshBasicMaterial color={accent} transparent opacity={0.28} />
    </mesh>
  );
}

export function Arena({ scene }: { readonly scene: RoomScene }): React.JSX.Element {
  const floorColor = useMemo(() => ARCHETYPE_FLOOR_COLOR[scene.archetype], [scene.archetype]);
  const wallColor = "#1b2432";
  const halfW = scene.halfW;
  const halfD = scene.halfD;
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0, 0]} receiveShadow={false}>
        <planeGeometry args={[halfW * 2, halfD * 2]} />
        <meshStandardMaterial color={floorColor} roughness={0.95} metalness={0.02} />
      </mesh>
      <ArchetypeFloorDetail archetype={scene.archetype} halfW={halfW} halfD={halfD} />

      <mesh position={[-(halfW + 0.4), 0.6, 0]}>
        <boxGeometry args={[0.8, 1.2, halfD * 2 + 1.6]} />
        <meshStandardMaterial color={wallColor} roughness={0.9} />
      </mesh>
      <mesh position={[halfW + 0.4, 0.6, 0]}>
        <boxGeometry args={[0.8, 1.2, halfD * 2 + 1.6]} />
        <meshStandardMaterial color={wallColor} roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.6, -(halfD + 0.4)]}>
        <boxGeometry args={[halfW * 2 + 1.6, 1.2, 0.8]} />
        <meshStandardMaterial color={wallColor} roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.6, halfD + 0.4]}>
        <boxGeometry args={[halfW * 2 + 1.6, 1.2, 0.8]} />
        <meshStandardMaterial color={wallColor} roughness={0.9} />
      </mesh>

      {scene.staticCircles.map((circle, index) => (
        <StaticProp key={`${circle.kind}-${String(index)}`} circle={circle} />
      ))}

      {scene.portals.map((portal, index) => (
        <group key={`portal-${String(index)}`} position={[portal.x, 0.05, portal.z]}>
          <mesh rotation-x={-Math.PI / 2}>
            <torusGeometry args={[0.85, 0.07, 8, 24]} />
            <meshStandardMaterial
              color="#4fd1c5"
              emissive="#2f9e96"
              emissiveIntensity={1.1}
              roughness={0.5}
            />
          </mesh>
          <mesh rotation-x={-Math.PI / 2} position={[0, -0.02, 0]}>
            <circleGeometry args={[0.7, 20]} />
            <meshBasicMaterial color="#173c3c" transparent opacity={0.5} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
