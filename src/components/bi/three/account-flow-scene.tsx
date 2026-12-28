"use client";

import * as React from "react";
import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import type { BiCameraPreset } from "@/lib/bi/filter-schema";
import { FINANCE_CHART_COLORS } from "@/lib/finance/amount-tone";
import { CameraRig, ContextLostWatcher, SceneLights } from "./scene-rig";

export type AccountFlowDatum = {
  id: string;
  alias: string;
  income: number;
  expenses: number;
  transfers: number;
};

export type AccountFlowHover = {
  accountId: string;
  alias: string;
  flow: "income" | "expenses" | "transfers";
  value: number;
};

export type AccountFlowSceneProps = {
  accounts: AccountFlowDatum[];
  maxValue: number;
  preset: BiCameraPreset;
  presetNonce: number;
  reducedMotion: boolean;
  onHover: (item: AccountFlowHover | null) => void;
  onSelect: (accountId: string, multi: boolean) => void;
  onContextLost: () => void;
};

const FLOW_KEYS = ["income", "expenses", "transfers"] as const;
const FLOW_COLORS: Record<(typeof FLOW_KEYS)[number], string> = {
  income: FINANCE_CHART_COLORS.income,
  expenses: FINANCE_CHART_COLORS.expense,
  transfers: FINANCE_CHART_COLORS.transfer,
};

function AccountFlowContent({
  accounts,
  maxValue,
  preset,
  presetNonce,
  reducedMotion,
  onHover,
  onSelect,
}: Omit<AccountFlowSceneProps, "onContextLost">) {
  const { invalidate } = useThree();
  const [hovered, setHovered] = React.useState<string | null>(null);
  const maxHeight = 4.4;
  const spacingX = 2.35;
  const spacingZ = 0.95;

  return (
    <>
      <SceneLights />
      <CameraRig
        preset={preset}
        nonce={presetNonce}
        reducedMotion={reducedMotion}
        target={[0, 1.4, 0]}
        positionScale={0.88}
      />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.03, 0]}>
        <planeGeometry args={[Math.max(8, (accounts.length + 2) * spacingX), 7]} />
        <meshStandardMaterial color="#cbd5e1" transparent opacity={0.16} roughness={0.9} />
      </mesh>
      <gridHelper args={[Math.max(9, (accounts.length + 2) * spacingX), Math.max(8, accounts.length * 2 + 4), "#94a3b8", "#cbd5e1"]} position={[0, 0.002, 0]} />

      {accounts.map((account, accountIndex) => {
        const x = (accountIndex - (accounts.length - 1) / 2) * spacingX;
        return FLOW_KEYS.map((flow, flowIndex) => {
          const value = account[flow];
          if (!(value > 0)) return null;
          const z = (flowIndex - 1) * spacingZ;
          const height = Math.max(0.08, (value / Math.max(1e-9, maxValue)) * maxHeight);
          const key = `${account.id}:${flow}`;
          const isHovered = hovered === key;
          return (
            <RoundedBox
              key={key}
              args={[1.1, height, 0.74]}
              radius={0.07}
              smoothness={2}
              steps={1}
              position={[x, height / 2, z]}
              onPointerOver={(event: ThreeEvent<PointerEvent>) => {
                event.stopPropagation();
                setHovered(key);
                onHover({ accountId: account.id, alias: account.alias, flow, value });
                invalidate();
              }}
              onPointerOut={(event: ThreeEvent<PointerEvent>) => {
                event.stopPropagation();
                setHovered((current) => (current === key ? null : current));
                onHover(null);
                invalidate();
              }}
              onClick={(event: ThreeEvent<MouseEvent>) => {
                event.stopPropagation();
                const native = event.nativeEvent as MouseEvent | undefined;
                onSelect(account.id, Boolean(native?.ctrlKey || native?.metaKey || native?.shiftKey));
              }}
            >
              <meshStandardMaterial
                color={FLOW_COLORS[flow]}
                roughness={0.48}
                metalness={0.16}
                emissive={isHovered ? "#f8fafc" : "#000000"}
                emissiveIntensity={isHovered ? 0.3 : 0}
                transparent={!isHovered}
                opacity={isHovered ? 1 : 0.92}
              />
            </RoundedBox>
          );
        });
      })}
    </>
  );
}

export function AccountFlowScene(props: AccountFlowSceneProps) {
  const { onContextLost, ...content } = props;
  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
      camera={{ position: [7.9, 7, 9.7], fov: 44, near: 0.1, far: 120 }}
      onPointerMissed={() => content.onHover(null)}
      aria-label="3D cashflow comparison cube"
      data-testid="bi-canvas-accounts"
    >
      <ContextLostWatcher onLost={onContextLost} />
      <AccountFlowContent {...content} />
    </Canvas>
  );
}
