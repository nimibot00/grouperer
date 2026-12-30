import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { FX_POOL_CAPACITY, type FxSystem } from "./fxSystem.js";

function makeResources() {
  const ringGeometry = new THREE.RingGeometry(0.84, 1, 32);
  const ringMaterial = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false,
  });
  const lineGeometry = new THREE.BoxGeometry(1, 0.04, 1);
  const lineMaterial = new THREE.MeshBasicMaterial({
    color: "#ffb347",
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    toneMapped: false,
  });
  const beamGeometry = new THREE.BoxGeometry(1, 1, 1);
  const beamMaterial = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const particleGeometry = new THREE.OctahedronGeometry(0.12, 0);
  const particleMaterial = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    toneMapped: false,
    depthWrite: false,
  });
  const trailGeometry = new THREE.SphereGeometry(0.42, 8, 6);
  const trailMaterial = new THREE.MeshBasicMaterial({
    color: "#4fd1c5",
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    toneMapped: false,
  });
  return {
    ringGeometry,
    ringMaterial,
    lineGeometry,
    lineMaterial,
    beamGeometry,
    beamMaterial,
    particleGeometry,
    particleMaterial,
    trailGeometry,
    trailMaterial,
    dispose() {
      ringGeometry.dispose();
      ringMaterial.dispose();
      lineGeometry.dispose();
      lineMaterial.dispose();
      beamGeometry.dispose();
      beamMaterial.dispose();
      particleGeometry.dispose();
      particleMaterial.dispose();
      trailGeometry.dispose();
      trailMaterial.dispose();
    },
  };
}

export function FxLayer({ fx }: { readonly fx: FxSystem }): React.JSX.Element {
  const resources = useMemo(makeResources, []);
  const ringsRef = useRef<THREE.InstancedMesh | null>(null);
  const linesRef = useRef<THREE.InstancedMesh | null>(null);
  const beamsRef = useRef<THREE.InstancedMesh | null>(null);
  const particlesRef = useRef<THREE.InstancedMesh | null>(null);
  const trailsRef = useRef<THREE.InstancedMesh | null>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);

  useEffect(() => () => resources.dispose(), [resources]);

  useEffect(() => {
    const meshes = [
      ringsRef.current,
      linesRef.current,
      beamsRef.current,
      particlesRef.current,
      trailsRef.current,
    ];
    for (const mesh of meshes) {
      if (mesh === null) continue;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
    }
  }, []);

  useFrame(() => {
    const nowMs = typeof performance !== "undefined" ? performance.now() : Date.now();
    fx.update(nowMs);
    dummy.quaternion.identity();

    // Ground rings / telegraphs.
    const rings = ringsRef.current;
    if (rings !== null) {
      let count = 0;
      for (const ring of fx.rings) {
        if (!ring.active || count >= FX_POOL_CAPACITY.rings) continue;
        const progress = Math.max(0, Math.min(1, (nowMs - ring.bornMs) / Math.max(1, ring.ttlMs)));
        const radius =
          ring.kind === "shockwave"
            ? ring.startRadius + (ring.endRadius - ring.startRadius) * progress
            : ring.radius * (0.82 + 0.18 * progress);
        dummy.position.set(ring.x, 0.07, ring.z);
        dummy.rotation.set(-Math.PI / 2, 0, 0);
        dummy.scale.set(radius, radius, 1);
        dummy.updateMatrix();
        rings.setMatrixAt(count, dummy.matrix);
        rings.setColorAt(count, color.set(ring.color));
        count += 1;
      }
      rings.count = count;
      rings.visible = count > 0;
      rings.instanceMatrix.needsUpdate = true;
      if (rings.instanceColor !== null) rings.instanceColor.needsUpdate = true;
    }

    // Charge line telegraphs.
    const lines = linesRef.current;
    if (lines !== null) {
      let count = 0;
      for (const line of fx.lines) {
        if (!line.active || count >= FX_POOL_CAPACITY.lines) continue;
        const dx = line.toX - line.fromX;
        const dz = line.toZ - line.fromZ;
        const length = Math.max(0.01, Math.hypot(dx, dz));
        dummy.position.set((line.fromX + line.toX) / 2, 0.06, (line.fromZ + line.toZ) / 2);
        dummy.rotation.set(0, Math.atan2(dx, dz), 0);
        dummy.scale.set(line.width, 1, length);
        dummy.updateMatrix();
        lines.setMatrixAt(count, dummy.matrix);
        count += 1;
      }
      lines.count = count;
      lines.visible = count > 0;
      lines.instanceMatrix.needsUpdate = true;
    }

    // Authoritative beam tracers.
    const beams = beamsRef.current;
    if (beams !== null) {
      let count = 0;
      for (const beam of fx.beams) {
        if (!beam.active || count >= FX_POOL_CAPACITY.beams) continue;
        const progress = Math.max(0, Math.min(1, (nowMs - beam.bornMs) / Math.max(1, beam.ttlMs)));
        const dx = beam.toX - beam.fromX;
        const dz = beam.toZ - beam.fromZ;
        const length = Math.max(0.01, Math.hypot(dx, dz));
        dummy.position.set((beam.fromX + beam.toX) / 2, 0.9, (beam.fromZ + beam.toZ) / 2);
        dummy.rotation.set(0, Math.atan2(dx, dz), 0);
        const thickness = 0.14 * (1 - progress * 0.55);
        dummy.scale.set(thickness, thickness, length);
        dummy.updateMatrix();
        beams.setMatrixAt(count, dummy.matrix);
        beams.setColorAt(
          count,
          color.set(beam.ally ? "#ff7a6b" : beam.blocked ? "#9fb6d6" : "#ffd27a"),
        );
        count += 1;
      }
      beams.count = count;
      beams.visible = count > 0;
      beams.instanceMatrix.needsUpdate = true;
      if (beams.instanceColor !== null) beams.instanceColor.needsUpdate = true;
    }

    // Pooled particles.
    const particles = particlesRef.current;
    if (particles !== null) {
      let count = 0;
      for (const particle of fx.particles) {
        if (!particle.active || count >= FX_POOL_CAPACITY.particles) continue;
        const progress = Math.max(
          0,
          Math.min(1, (nowMs - particle.bornMs) / Math.max(1, particle.ttlMs)),
        );
        const scale = particle.size * (1 - progress * 0.55);
        dummy.position.set(particle.x, particle.y, particle.z);
        dummy.rotation.set(progress * 4, progress * 3, 0);
        dummy.scale.set(scale, scale, scale);
        dummy.updateMatrix();
        particles.setMatrixAt(count, dummy.matrix);
        particles.setColorAt(count, color.set(particle.color));
        count += 1;
      }
      particles.count = count;
      particles.visible = count > 0;
      particles.instanceMatrix.needsUpdate = true;
      if (particles.instanceColor !== null) particles.instanceColor.needsUpdate = true;
    }

    // Dash afterimages.
    const trails = trailsRef.current;
    if (trails !== null) {
      let count = 0;
      for (const trail of fx.dashTrails) {
        if (!trail.active || count >= FX_POOL_CAPACITY.dashTrails) continue;
        const progress = Math.max(
          0,
          Math.min(1, (nowMs - trail.bornMs) / Math.max(1, trail.ttlMs)),
        );
        const scale = 1 - progress * 0.5;
        dummy.position.set(trail.x, 0.85, trail.z);
        dummy.rotation.set(0, progress * 2, 0);
        dummy.scale.set(scale, scale * 1.4, scale);
        dummy.updateMatrix();
        trails.setMatrixAt(count, dummy.matrix);
        count += 1;
      }
      trails.count = count;
      trails.visible = count > 0;
      trails.instanceMatrix.needsUpdate = true;
    }
  });

  return (
    <group>
      <instancedMesh
        ref={ringsRef}
        args={[resources.ringGeometry, resources.ringMaterial, FX_POOL_CAPACITY.rings]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={linesRef}
        args={[resources.lineGeometry, resources.lineMaterial, FX_POOL_CAPACITY.lines]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={beamsRef}
        args={[resources.beamGeometry, resources.beamMaterial, FX_POOL_CAPACITY.beams]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={particlesRef}
        args={[resources.particleGeometry, resources.particleMaterial, FX_POOL_CAPACITY.particles]}
        frustumCulled={false}
      />
      <instancedMesh
        ref={trailsRef}
        args={[resources.trailGeometry, resources.trailMaterial, FX_POOL_CAPACITY.dashTrails]}
        frustumCulled={false}
      />
    </group>
  );
}
