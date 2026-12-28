"use client";

import * as React from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";
import type { BiCameraPreset } from "@/lib/bi/filter-schema";

const PRESET_POSITIONS: Record<BiCameraPreset, [number, number, number]> = {
  isometric: [9, 8, 11],
  top: [0, 16, 0.01],
  front: [0, 4, 15],
  reset: [9, 8, 11],
};

/**
 * Controles de câmera procedurais: OrbitControls com damping suave, presets
 * animados (desativados em `prefers-reduced-motion`) e invalidação explícita
 * para `frameloop="demand"`. Nenhuma auto-rotação contínua.
 */
export function CameraRig({
  preset,
  nonce,
  reducedMotion,
  target = [0, 1.2, 0],
  positionScale = 1,
}: {
  preset: BiCameraPreset;
  nonce: number;
  reducedMotion: boolean;
  target?: [number, number, number];
  positionScale?: number;
}) {
  const controlsRef = React.useRef<OrbitControlsImpl | null>(null);
  const { camera, invalidate } = useThree();
  const animationRef = React.useRef<{
    from: THREE.Vector3;
    to: THREE.Vector3;
    start: number;
    duration: number;
  } | null>(null);
  const [tx, ty, tz] = target;

  React.useEffect(() => {
    const base = PRESET_POSITIONS[preset] ?? PRESET_POSITIONS.reset;
    const to = new THREE.Vector3(base[0] * positionScale, base[1] * positionScale, base[2] * positionScale);
    const controls = controlsRef.current;
    controls?.target.set(tx, ty, tz);
    if (reducedMotion) {
      animationRef.current = null;
      camera.position.copy(to);
      controls?.update();
      invalidate();
      return;
    }
    animationRef.current = {
      from: camera.position.clone(),
      to,
      start: typeof performance !== "undefined" ? performance.now() : 0,
      duration: 420,
    };
    invalidate();
  }, [preset, nonce, reducedMotion, camera, invalidate, tx, ty, tz, positionScale]);

  useFrame(() => {
    const animation = animationRef.current;
    if (!animation) return;
    const now = typeof performance !== "undefined" ? performance.now() : animation.start + animation.duration;
    const progress = Math.min(1, (now - animation.start) / animation.duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    camera.position.lerpVectors(animation.from, animation.to, eased);
    controlsRef.current?.update();
    if (progress < 1) invalidate();
    else animationRef.current = null;
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping={!reducedMotion}
      dampingFactor={0.08}
      enablePan={false}
      minDistance={4}
      maxDistance={36}
      target={[tx, ty, tz]}
      onChange={() => invalidate()}
    />
  );
}

/** Detecta perda de contexto WebGL e delega ao wrapper o fallback 2D. */
export function ContextLostWatcher({ onLost }: { onLost: () => void }) {
  const { gl } = useThree();
  React.useEffect(() => {
    const canvas = gl.domElement;
    const handler = (event: Event) => {
      event.preventDefault();
      onLost();
    };
    canvas.addEventListener("webglcontextlost", handler, false);
    return () => canvas.removeEventListener("webglcontextlost", handler, false);
  }, [gl, onLost]);
  return null;
}

export function SceneLights({ intensity = 1 }: { intensity?: number }) {
  return (
    <>
      <ambientLight intensity={0.78 * intensity} />
      <directionalLight position={[7, 11, 7]} intensity={1.5 * intensity} color="#ffffff" />
      <directionalLight position={[-8, 6, -5]} intensity={0.55 * intensity} color="#99f6e4" />
    </>
  );
}
