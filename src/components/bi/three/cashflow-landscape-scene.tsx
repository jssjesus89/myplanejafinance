"use client";

import * as React from "react";
import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import type { BiCameraPreset } from "@/lib/bi/filter-schema";
import { CameraRig, ContextLostWatcher, SceneLights } from "./scene-rig";

export type LandscapeBar = {
  key: string;
  categoryId: string;
  categoryLabel: string;
  month: string;
  value: number;
  color: string;
};

export type CashflowLandscapeSceneProps = {
  bars: LandscapeBar[];
  months: string[];
  categoryCount: number;
  maxValue: number;
  preset: BiCameraPreset;
  presetNonce: number;
  reducedMotion: boolean;
  onHover: (bar: LandscapeBar | null) => void;
  onSelect: (bar: LandscapeBar, multi: boolean) => void;
  onContextLost: () => void;
};

function barPosition(categoryIndex: number, monthIndex: number, categoryCount: number, monthCount: number) {
  const spacingX = 1.28;
  const spacingZ = 1.12;
  const x = (categoryIndex - (categoryCount - 1) / 2) * spacingX;
  const z = (monthIndex - (monthCount - 1) / 2) * spacingZ;
  return [x, z] as const;
}

function LandscapeContent({
  bars,
  months,
  categoryCount,
  maxValue,
  preset,
  presetNonce,
  reducedMotion,
  onHover,
  onSelect,
}: Omit<CashflowLandscapeSceneProps, "onContextLost">) {
  const { invalidate } = useThree();
  const [hovered, setHovered] = React.useState<string | null>(null);
  const maxHeight = 4.8;
  const uniqueCategories = React.useMemo(() => {
    const seen: string[] = [];
    for (const bar of bars) if (!seen.includes(bar.categoryId)) seen.push(bar.categoryId);
    return seen;
  }, [bars]);
  const monthIndex = React.useMemo(() => new Map(months.map((month, index) => [month, index])), [months]);
  const categoryIndex = React.useMemo(
    () => new Map(uniqueCategories.map((id, index) => [id, index])),
    [uniqueCategories],
  );

  const width = Math.max(6, (categoryCount + 1) * 1.28);
  const depth = Math.max(5, (months.length + 1) * 1.12);
  const gridSize = Math.max(width, depth);

  const handleOver = (event: ThreeEvent<PointerEvent>, bar: LandscapeBar) => {
    event.stopPropagation();
    if (hovered !== bar.key) setHovered(bar.key);
    onHover(bar);
    invalidate();
  };
  const handleOut = (event: ThreeEvent<PointerEvent>, bar: LandscapeBar) => {
    event.stopPropagation();
    setHovered((current) => (current === bar.key ? null : current));
    onHover(null);
    invalidate();
  };
  const handleClick = (event: ThreeEvent<MouseEvent>, bar: LandscapeBar) => {
    event.stopPropagation();
    const native = event.nativeEvent as MouseEvent | undefined;
    onSelect(bar, Boolean(native?.ctrlKey || native?.metaKey || native?.shiftKey));
  };

  return (
    <>
      <SceneLights />
      <CameraRig preset={preset} nonce={presetNonce} reducedMotion={reducedMotion} target={[0, 1.5, 0]} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.03, 0]} receiveShadow>
        <planeGeometry args={[width + 3, depth + 3]} />
        <meshStandardMaterial color="#cbd5e1" transparent opacity={0.18} roughness={0.9} />
      </mesh>
      <gridHelper args={[gridSize + 3, Math.max(8, Math.round(gridSize)), "#94a3b8", "#cbd5e1"]} position={[0, 0.002, 0]} />

      {bars.map((bar) => {
        const xIndex = categoryIndex.get(bar.categoryId) ?? 0;
        const zIndex = monthIndex.get(bar.month) ?? 0;
        const [x, z] = barPosition(xIndex, zIndex, Math.max(1, categoryCount), Math.max(1, months.length));
        const height = Math.max(0.08, (bar.value / Math.max(1e-9, maxValue)) * maxHeight);
        const isHovered = hovered === bar.key;
        return (
          <RoundedBox
            key={bar.key}
            args={[0.86, height, 0.8]}
            radius={0.06}
            smoothness={2}
            steps={1}
            position={[x, height / 2, z]}
            onPointerOver={(event) => handleOver(event, bar)}
            onPointerOut={(event) => handleOut(event, bar)}
            onClick={(event) => handleClick(event, bar)}
          >
            <meshStandardMaterial
              color={bar.color}
              roughness={0.5}
              metalness={0.18}
              emissive={isHovered ? "#f8fafc" : "#000000"}
              emissiveIntensity={isHovered ? 0.32 : 0}
              transparent={!isHovered}
              opacity={isHovered ? 1 : 0.92}
            />
          </RoundedBox>
        );
      })}
    </>
  );
}

export function CashflowLandscapeScene(props: CashflowLandscapeSceneProps) {
  const { onContextLost, ...content } = props;
  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      camera={{ position: [9, 8, 11], fov: 42, near: 0.1, far: 120 }}
      onPointerMissed={() => {
        content.onHover(null);
      }}
      aria-label="3D expense landscape"
      data-testid="bi-canvas-landscape"
    >
      <ContextLostWatcher onLost={onContextLost} />
      <LandscapeContent {...content} />
    </Canvas>
  );
}
