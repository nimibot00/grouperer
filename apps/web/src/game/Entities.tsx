import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { createSampledState, type SampledState } from "../net/interpolation.js";
import type { NetStore } from "../net/store.js";
import {
  createEntityPose,
  ENEMY_CAPACITY,
  type EntityPose,
  enemyColor,
  enemyKindIndex,
  enemyProfile,
  hpBarColor,
  PROJECTILE_CAPACITY,
  projectileColor,
  writeEnemyPose,
  writeProjectilePose,
} from "./entityPose.js";

const ENEMY_KINDS = [1, 2, 3, 4, 5, 6, 7] as const;

function createEnemyGeometry(kind: number): THREE.BufferGeometry {
  switch (kind) {
    case 1:
      return new THREE.IcosahedronGeometry(0.55, 0);
    case 2:
      return new THREE.OctahedronGeometry(0.55, 0);
    case 3:
      return new THREE.CylinderGeometry(0.42, 0.6, 1.1, 7);
    case 4:
      return new THREE.BoxGeometry(1.1, 1.1, 1.1);
    case 5:
      return new THREE.DodecahedronGeometry(1.5, 0);
    case 6:
      return new THREE.SphereGeometry(1.3, 14, 10);
    default:
      return new THREE.ConeGeometry(1.7, 3.2, 9);
  }
}

interface EntityResources {
  readonly enemyGeometries: readonly THREE.BufferGeometry[];
  readonly enemyMaterials: readonly THREE.MeshStandardMaterial[];
  readonly fallbackGeometry: THREE.BufferGeometry;
  readonly fallbackMaterial: THREE.MeshStandardMaterial;
  readonly hpGeometry: THREE.PlaneGeometry;
  readonly hpMaterial: THREE.MeshBasicMaterial;
  readonly orbGeometry: THREE.SphereGeometry;
  readonly orbMaterial: THREE.MeshStandardMaterial;
  dispose(): void;
}

function createResources(): EntityResources {
  const enemyGeometries = ENEMY_KINDS.map((kind) => createEnemyGeometry(kind));
  const enemyMaterials = ENEMY_KINDS.map(
    (kind) =>
      new THREE.MeshStandardMaterial({
        color: enemyColor(kind),
        emissive: enemyColor(kind),
        emissiveIntensity: 0.16,
        roughness: 0.72,
        metalness: 0.05,
      }),
  );
  const fallbackGeometry = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  const fallbackMaterial = new THREE.MeshStandardMaterial({ color: "#6e8f5e" });
  const hpGeometry = new THREE.PlaneGeometry(1, 1);
  const hpMaterial = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    depthTest: false,
    transparent: true,
    toneMapped: false,
  });
  const orbGeometry = new THREE.SphereGeometry(0.3, 10, 8);
  const orbMaterial = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    emissive: "#ffffff",
    emissiveIntensity: 0.75,
    roughness: 0.3,
    metalness: 0.1,
  });
  return {
    enemyGeometries,
    enemyMaterials,
    fallbackGeometry,
    fallbackMaterial,
    hpGeometry,
    hpMaterial,
    orbGeometry,
    orbMaterial,
    dispose() {
      for (const geometry of enemyGeometries) geometry.dispose();
      for (const material of enemyMaterials) material.dispose();
      fallbackGeometry.dispose();
      fallbackMaterial.dispose();
      hpGeometry.dispose();
      hpMaterial.dispose();
      orbGeometry.dispose();
      orbMaterial.dispose();
    },
  };
}

export function Entities({ store }: { readonly store: NetStore }): React.JSX.Element {
  const resources = useMemo(createResources, []);
  const enemyMeshes = useRef<Array<THREE.InstancedMesh | null>>([]);
  const hpMesh = useRef<THREE.InstancedMesh | null>(null);
  const orbMesh = useRef<THREE.InstancedMesh | null>(null);
  const sampledRef = useRef<SampledState | null>(null);
  if (sampledRef.current === null) sampledRef.current = createSampledState();
  const sampledPool = sampledRef.current;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const tempColor = useMemo(() => new THREE.Color(), []);
  const pose = useMemo<EntityPose>(() => createEntityPose(), []);
  const counts = useMemo(() => new Uint8Array(ENEMY_KINDS.length), []);
  const camera = useThree((state) => state.camera);

  useEffect(() => () => resources.dispose(), [resources]);

  useEffect(() => {
    for (const mesh of enemyMeshes.current) {
      if (mesh === null || mesh === undefined) continue;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
    }
    const hp = hpMesh.current;
    if (hp !== null) {
      hp.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let index = 0; index < ENEMY_CAPACITY; index += 1) {
        hp.setColorAt(index, tempColor.set("#6fe08a"));
      }
      hp.count = 0;
    }
    const orbs = orbMesh.current;
    if (orbs !== null) {
      orbs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let index = 0; index < PROJECTILE_CAPACITY; index += 1) {
        orbs.setColorAt(index, tempColor.set("#ffd27a"));
      }
      orbs.count = 0;
    }
  }, [tempColor]);

  useFrame((state) => {
    const sampled = sampledPool;
    const buffer = store.getFrameBuffer();
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    const hasSample = buffer.sample(nowMs, sampled);
    const timeMs = state.clock.elapsedTime * 1000;

    if (!hasSample) {
      for (const mesh of enemyMeshes.current)
        if (mesh !== null && mesh !== undefined) mesh.count = 0;
      if (hpMesh.current !== null) hpMesh.current.count = 0;
      if (orbMesh.current !== null) orbMesh.current.count = 0;
      return;
    }

    counts.fill(0);

    // Enemy instances grouped by kind.
    for (let index = 0; index < sampled.enemyCount; index += 1) {
      const enemy = sampled.enemies[index];
      if (enemy === undefined) continue;
      const kindIndex = enemyKindIndex(enemy.kind);
      if (kindIndex === null) continue;
      const mesh = enemyMeshes.current[kindIndex];
      if (mesh === null || mesh === undefined) continue;
      const slot = counts[kindIndex] ?? 0;
      if (slot >= ENEMY_CAPACITY) continue;
      counts[kindIndex] = slot + 1;
      writeEnemyPose(
        pose,
        enemy.kind,
        enemy.x,
        enemy.z,
        enemy.facingX,
        enemy.facingZ,
        enemy.flags,
        timeMs,
      );
      dummy.position.set(pose.x, pose.y, pose.z);
      dummy.rotation.set(pose.rotX, pose.rotY, pose.rotZ);
      dummy.scale.set(pose.sx, pose.sy, pose.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(slot, dummy.matrix);
    }
    for (let kindIndex = 0; kindIndex < ENEMY_KINDS.length; kindIndex += 1) {
      const mesh = enemyMeshes.current[kindIndex];
      if (mesh === null || mesh === undefined) continue;
      const used = counts[kindIndex] ?? 0;
      mesh.count = used;
      mesh.visible = used > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }

    // Pooled billboard HP/status bars.
    const hp = hpMesh.current;
    if (hp !== null) {
      let bars = 0;
      for (let index = 0; index < sampled.enemyCount && bars < ENEMY_CAPACITY; index += 1) {
        const enemy = sampled.enemies[index];
        if (enemy === undefined) continue;
        const ratio = enemy.maxHp > 0 ? Math.max(0, Math.min(1, enemy.hp / enemy.maxHp)) : 0;
        const profile = enemyProfile(enemy.kind);
        dummy.position.set(enemy.x, profile.barY, enemy.z);
        dummy.quaternion.copy(camera.quaternion);
        dummy.scale.set(Math.max(0.18, ratio) * 0.95, 0.11, 1);
        dummy.updateMatrix();
        hp.setMatrixAt(bars, dummy.matrix);
        hp.setColorAt(bars, tempColor.set(hpBarColor(ratio, enemy.flags)));
        bars += 1;
      }
      hp.count = bars;
      hp.visible = bars > 0;
      hp.instanceMatrix.needsUpdate = true;
      if (hp.instanceColor !== null) hp.instanceColor.needsUpdate = true;
    }
    dummy.quaternion.identity();

    // Pooled enemy projectiles / orbs (max 64).
    const orbs = orbMesh.current;
    if (orbs !== null) {
      let orbsUsed = 0;
      for (
        let index = 0;
        index < sampled.projectileCount && orbsUsed < PROJECTILE_CAPACITY;
        index += 1
      ) {
        const projectile = sampled.projectiles[index];
        if (projectile === undefined) continue;
        writeProjectilePose(pose, projectile.kind, projectile.x, projectile.z, timeMs);
        dummy.position.set(pose.x, pose.y, pose.z);
        dummy.rotation.set(pose.rotX, pose.rotY, pose.rotZ);
        dummy.scale.set(pose.sx, pose.sy, pose.sz);
        dummy.updateMatrix();
        orbs.setMatrixAt(orbsUsed, dummy.matrix);
        orbs.setColorAt(orbsUsed, tempColor.set(projectileColor(projectile.kind)));
        orbsUsed += 1;
      }
      orbs.count = orbsUsed;
      orbs.visible = orbsUsed > 0;
      orbs.instanceMatrix.needsUpdate = true;
      if (orbs.instanceColor !== null) orbs.instanceColor.needsUpdate = true;
    }
  });

  return (
    <group>
      {ENEMY_KINDS.map((kind, index) => (
        <instancedMesh
          key={kind}
          ref={(value) => {
            enemyMeshes.current[index] = value;
          }}
          args={[
            resources.enemyGeometries[index] ?? resources.fallbackGeometry,
            resources.enemyMaterials[index] ?? resources.fallbackMaterial,
            ENEMY_CAPACITY,
          ]}
          frustumCulled={false}
        />
      ))}
      <instancedMesh
        ref={hpMesh}
        args={[resources.hpGeometry, resources.hpMaterial, ENEMY_CAPACITY]}
        frustumCulled={false}
        renderOrder={2}
      />
      <instancedMesh
        ref={orbMesh}
        args={[resources.orbGeometry, resources.orbMaterial, PROJECTILE_CAPACITY]}
        frustumCulled={false}
      />
    </group>
  );
}
