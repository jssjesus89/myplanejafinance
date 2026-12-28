"use client";

import * as React from "react";
import * as THREE from "three";
import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import type { BiCameraPreset } from "@/lib/bi/filter-schema";
import { CameraRig, ContextLostWatcher, SceneLights } from "./scene-rig";

export type DebtSurfacePoint = {
  id: string;
  label: string;
  monthlyRate: number;
  baselineMonths: number;
  scenarioMonths: number | null;
};

export type DebtSurfaceHover = DebtSurfacePoint & {
  kind: "baseline" | "scenario";
  costPer100: number;
  months: number;
};

export type DebtSurfaceSceneProps = {
  points: DebtSurfacePoint[];
  maxRate: number;
  maxMonths: number;
  preset: BiCameraPreset;
  presetNonce: number;
  reducedMotion: boolean;
  onHover: (point: DebtSurfaceHover | null) => void;
  onContextLost: () => void;
};

/** Custo total de juros (PRICE) por 100 unidades de saldo. */
export function debtCostPer100(monthlyRate: number, months: number): number {
  const n = Math.max(1, Math.round(months));
  const rate = Math.max(0, Math.min(1, monthlyRate));
  const principal = 100;
  if (rate <= 1e-9) return 0;
  const factor = Math.pow(1 + rate, n);
  const payment = (principal * rate * factor) / (factor - 1);
  return Math.max(0, payment * n - principal);
}

const GRID_SEGMENTS = 18;
const PLANE_WIDTH = 8;
const PLANE_DEPTH = 8;
const MAX_HEIGHT = 4.2;

function SurfaceMesh({ maxRate, maxMonths }: { maxRate: number; maxMonths: number }) {
  const surface = React.useMemo(() => {
    const size = GRID_SEGMENTS + 1;
    const positions = new Float32Array(size * size * 3);
    const rawCosts = new Float32Array(size * size);
    let maxCost = 0;
    for (let i = 0; i < size; i += 1) {
      const rate = (i / GRID_SEGMENTS) * Math.max(0.001, maxRate);
      for (let j = 0; j < size; j += 1) {
        const months = 1 + (j / GRID_SEGMENTS) * Math.max(1, maxMonths - 1);
        const cost = debtCostPer100(rate, months);
        const index = i * size + j;
        rawCosts[index] = cost;
        if (cost > maxCost) maxCost = cost;
        positions[index * 3] = (i / GRID_SEGMENTS - 0.5) * PLANE_WIDTH;
        positions[index * 3 + 1] = 0;
        positions[index * 3 + 2] = (j / GRID_SEGMENTS - 0.5) * PLANE_DEPTH;
      }
    }
    const colors = new Float32Array(size * size * 3);
    const low = new THREE.Color("#0ea5e9");
    const high = new THREE.Color("#dc2626");
    const mid = new THREE.Color("#f59e0b");
    for (let i = 0; i < size; i += 1) {
      for (let j = 0; j < size; j += 1) {
        const index = i * size + j;
        const normalized = maxCost > 0 ? rawCosts[index]! / maxCost : 0;
        positions[index * 3 + 1] = normalized * MAX_HEIGHT;
        const color = normalized < 0.5
          ? low.clone().lerp(mid, normalized * 2)
          : mid.clone().lerp(high, (normalized - 0.5) * 2);
        colors[index * 3] = color.r;
        colors[index * 3 + 1] = color.g;
        colors[index * 3 + 2] = color.b;
      }
    }
    const indices: number[] = [];
    for (let i = 0; i < GRID_SEGMENTS; i += 1) {
      for (let j = 0; j < GRID_SEGMENTS; j += 1) {
        const a = i * size + j;
        const b = (i + 1) * size + j;
        const c = (i + 1) * size + j + 1;
        const d = i * size + j + 1;
        indices.push(a, b, d, b, c, d);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.55,
      metalness: 0.12,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.94,
    });
    return { geometry, material, maxCost };
  }, [maxRate, maxMonths]);

  React.useEffect(
    () => () => {
      surface.geometry.dispose();
      surface.material.dispose();
    },
    [surface],
  );

  return <mesh geometry={surface.geometry} material={surface.material} />;
}

function DebtSurfaceContent({
  points,
  maxRate,
  maxMonths,
  preset,
  presetNonce,
  reducedMotion,
  onHover,
}: Omit<DebtSurfaceSceneProps, "onContextLost">) {
  const { invalidate } = useThree();
  const [hovered, setHovered] = React.useState<string | null>(null);
  const safeMaxRate = Math.max(0.01, maxRate);
  const safeMaxMonths = Math.max(2, maxMonths);
  const scale = 0.84;

  return (
    <>
      <SceneLights intensity={0.95} />
      <CameraRig
        preset={preset}
        nonce={presetNonce}
        reducedMotion={reducedMotion}
        target={[0, 0.8, 0]}
        positionScale={scale}
      />
      <SurfaceMesh maxRate={safeMaxRate} maxMonths={safeMaxMonths} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.04, 0]}>
        <planeGeometry args={[PLANE_WIDTH + 2, PLANE_DEPTH + 2]} />
        <meshStandardMaterial color="#cbd5e1" transparent opacity={0.14} roughness={0.9} />
      </mesh>
      <gridHelper args={[PLANE_WIDTH + 2, 10, "#94a3b8", "#cbd5e1"]} position={[0, -0.03, 0]} />

      {points.map((point) => {
        const rate = Math.max(0, Math.min(1, point.monthlyRate));
        const x = (rate / safeMaxRate - 0.5) * PLANE_WIDTH;
        const markers: Array<{ kind: "baseline" | "scenario"; months: number }> = [
          { kind: "baseline", months: point.baselineMonths },
        ];
        if (point.scenarioMonths !== null) {
          markers.push({ kind: "scenario", months: point.scenarioMonths });
        }
        return markers.map((marker) => {
          const months = Math.max(1, Math.min(safeMaxMonths, marker.months));
          const z = ((months - 1) / (safeMaxMonths - 1) - 0.5) * PLANE_DEPTH;
          const cost = debtCostPer100(rate, months);
          const localMax = Math.max(1e-9, debtCostPer100(safeMaxRate, safeMaxMonths));
          const y = (cost / localMax) * MAX_HEIGHT + 0.16;
          const key = `${point.id}:${marker.kind}`;
          const isHovered = hovered === key;
          const color = marker.kind === "baseline" ? "#f59e0b" : "#10b981";
          const handleOver = (event: ThreeEvent<PointerEvent>) => {
            event.stopPropagation();
            setHovered(key);
            onHover({ ...point, kind: marker.kind, months, costPer100: cost });
            invalidate();
          };
          const handleOut = (event: ThreeEvent<PointerEvent>) => {
            event.stopPropagation();
            setHovered((current) => (current === key ? null : current));
            onHover(null);
            invalidate();
          };
          return (
            <mesh
              key={key}
              position={[x, y, z]}
              scale={isHovered ? 1.35 : 1}
              onPointerOver={handleOver}
              onPointerOut={handleOut}
            >
              <sphereGeometry args={[0.14, 18, 18]} />
              <meshStandardMaterial
                color={color}
                emissive={color}
                emissiveIntensity={isHovered ? 0.75 : 0.25}
                roughness={0.35}
                metalness={0.2}
              />
            </mesh>
          );
        });
      })}
    </>
  );
}

export function DebtSurfaceScene(props: DebtSurfaceSceneProps) {
  const { onContextLost, ...content } = props;
  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      camera={{ position: [7.5, 6.7, 9.2], fov: 44, near: 0.1, far: 120 }}
      onPointerMissed={() => content.onHover(null)}
      aria-label="3D amortization and interest surface"
      data-testid="bi-canvas-debt"
    >
      <ContextLostWatcher onLost={onContextLost} />
      <DebtSurfaceContent {...content} />
    </Canvas>
  );
}
