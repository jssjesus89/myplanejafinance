"use client";

import * as React from "react";
import type { BiWidgetId } from "@/lib/bi/filter-schema";

export type BiCanvasActions = {
  onHideWidget?: (id: BiWidgetId) => void;
};

const BiCanvasActionsContext = React.createContext<BiCanvasActions>({});

export function BiCanvasActionsProvider({
  value,
  children,
}: {
  value: BiCanvasActions;
  children: React.ReactNode;
}) {
  return <BiCanvasActionsContext.Provider value={value}>{children}</BiCanvasActionsContext.Provider>;
}

export function useBiCanvasActions(): BiCanvasActions {
  return React.useContext(BiCanvasActionsContext);
}
