/**
 * Persistência server-side de workspaces e bookmarks do Estúdio BI.
 *
 * Implementação em paridade demo (Vitest/E2E/local) e Prisma (produção).
 * Toda consulta é escopada por `userId` (anti-IDOR); o conteúdo persistido é
 * validado novamente na leitura (layout por `validateBiLayouts` e filtros por
 * `biPersistedFiltersSchema`), nunca contendo valores monetários ou PII.
 */
import { randomUUID } from "node:crypto";
import { getDemoState } from "@/lib/demo-store";
import { getPrisma } from "@/lib/prisma";
import { isDemoMode } from "@/lib/repository";
import {
  BI_WIDGET_IDS,
  biPersistedFiltersSchema,
  createDefaultBiFilters,
  pickPersistedBiFilters,
  biCameraPresetSchema,
  type BiBookmarkCreateInput,
  type BiBookmarkUpdateInput,
  type BiCameraPreset,
  type BiLayouts,
  type BiPersistedFilters,
  type BiWidgetId,
  type BiWorkspaceCreateInput,
  type BiWorkspaceUpdateInput,
} from "./filter-schema";
import { validateBiLayouts } from "./layout-validation";
import { createDefaultBiLayouts } from "./filter-schema";
import type { DemoBiBookmark, DemoBiWorkspace } from "@/lib/demo-data";

export type BiWorkspaceDto = {
  id: string;
  name: string;
  isDefault: boolean;
  layout: BiLayouts;
  visibleWidgets: BiWidgetId[];
  createdAt: string;
  updatedAt: string;
};

export type BiBookmarkDto = {
  id: string;
  workspaceId: string | null;
  name: string;
  filters: BiPersistedFilters;
  cameraPreset: BiCameraPreset | null;
  createdAt: string;
  updatedAt: string;
};

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value) return value;
  return new Date().toISOString();
}

function safeLayout(raw: unknown): BiLayouts {
  return validateBiLayouts(raw) ?? createDefaultBiLayouts();
}

function safeVisibleWidgets(raw: unknown): BiWidgetId[] {
  if (!Array.isArray(raw)) return [...BI_WIDGET_IDS];
  const allowed = new Set<string>(BI_WIDGET_IDS);
  const seen = new Set<string>();
  const out: BiWidgetId[] = [];
  for (const item of raw) {
    if (typeof item === "string" && allowed.has(item) && !seen.has(item)) {
      seen.add(item);
      out.push(item as BiWidgetId);
    }
  }
  return out.length > 0 ? out : [...BI_WIDGET_IDS];
}

function safePersistedFilters(raw: unknown): BiPersistedFilters {
  const parsed = biPersistedFiltersSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  return pickPersistedBiFilters(createDefaultBiFilters());
}

function safeCameraPreset(raw: unknown): BiCameraPreset | null {
  const parsed = biCameraPresetSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

function mapWorkspace(raw: {
  id: string;
  name: string;
  isDefault: boolean;
  layoutJson: unknown;
  visibleWidgets: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}): BiWorkspaceDto {
  return {
    id: raw.id,
    name: String(raw.name ?? "Painel"),
    isDefault: Boolean(raw.isDefault),
    layout: safeLayout(raw.layoutJson),
    visibleWidgets: safeVisibleWidgets(raw.visibleWidgets),
    createdAt: iso(raw.createdAt),
    updatedAt: iso(raw.updatedAt),
  };
}

function mapBookmark(raw: {
  id: string;
  workspaceId: string | null;
  name: string;
  filtersJson: unknown;
  cameraPreset: unknown;
  createdAt: unknown;
  updatedAt: unknown;
}): BiBookmarkDto {
  return {
    id: raw.id,
    workspaceId: raw.workspaceId ?? null,
    name: String(raw.name ?? "Bookmark"),
    filters: safePersistedFilters(raw.filtersJson),
    cameraPreset: safeCameraPreset(raw.cameraPreset),
    createdAt: iso(raw.createdAt),
    updatedAt: iso(raw.updatedAt),
  };
}

function demoWorkspaces(state: Awaited<ReturnType<typeof getDemoState>>): DemoBiWorkspace[] {
  if (!Array.isArray(state.biWorkspaces)) state.biWorkspaces = [];
  return state.biWorkspaces;
}

function demoBookmarks(state: Awaited<ReturnType<typeof getDemoState>>): DemoBiBookmark[] {
  if (!Array.isArray(state.biBookmarks)) state.biBookmarks = [];
  return state.biBookmarks;
}

export function getBiPrismaClient() {
  const client = getPrisma();
  if (!client) throw new Error("DATABASE_URL ausente para persistência BI.");
  return client;
}

/* -------------------------------------------------------------------------- */
/* Workspaces                                                                 */
/* -------------------------------------------------------------------------- */

export async function listBiWorkspaces(userId: string): Promise<BiWorkspaceDto[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return demoWorkspaces(state)
      .filter((item) => item.userId === userId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((item) => mapWorkspace(item));
  }
  const rows = await getBiPrismaClient().biWorkspace.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((row: any) => mapWorkspace(row));
}

export async function createBiWorkspace(
  userId: string,
  input: BiWorkspaceCreateInput,
): Promise<BiWorkspaceDto> {
  const layout = validateBiLayouts(input.layout);
  if (!layout) throw new Error("INVALID_LAYOUT");
  const visibleWidgets = safeVisibleWidgets(input.visibleWidgets);
  const now = new Date();

  if (isDemoMode()) {
    const state = await getDemoState();
    const list = demoWorkspaces(state);
    const existing = list.filter((item) => item.userId === userId);
    const makeDefault = input.isDefault === true || existing.length === 0;
    if (makeDefault) {
      for (const item of existing) item.isDefault = false;
    }
    const created: DemoBiWorkspace = {
      id: `biw-${randomUUID()}`,
      userId,
      name: input.name,
      isDefault: makeDefault,
      layoutJson: layout,
      visibleWidgets,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    list.push(created);
    return mapWorkspace(created);
  }

  const client = getBiPrismaClient();
  const row = await client.$transaction(async (tx: any) => {
    const count = await tx.biWorkspace.count({ where: { userId } });
    const makeDefault = input.isDefault === true || count === 0;
    if (makeDefault) {
      await tx.biWorkspace.updateMany({ where: { userId, isDefault: true }, data: { isDefault: false } });
    }
    return tx.biWorkspace.create({
      data: {
        userId,
        name: input.name,
        isDefault: makeDefault,
        layoutJson: layout as any,
        visibleWidgets,
      },
    });
  });
  return mapWorkspace(row);
}

export async function updateBiWorkspace(
  userId: string,
  input: BiWorkspaceUpdateInput,
): Promise<BiWorkspaceDto | null> {
  const layout = input.layout !== undefined ? validateBiLayouts(input.layout) : undefined;
  if (input.layout !== undefined && !layout) throw new Error("INVALID_LAYOUT");
  const visibleWidgets =
    input.visibleWidgets !== undefined ? safeVisibleWidgets(input.visibleWidgets) : undefined;
  const now = new Date();

  if (isDemoMode()) {
    const state = await getDemoState();
    const list = demoWorkspaces(state);
    const target = list.find((item) => item.id === input.id && item.userId === userId);
    if (!target) return null;
    if (input.isDefault === true) {
      for (const item of list) {
        if (item.userId === userId) item.isDefault = false;
      }
    }
    if (input.name !== undefined) target.name = input.name;
    if (input.isDefault !== undefined) target.isDefault = input.isDefault;
    if (layout !== undefined) target.layoutJson = layout;
    if (visibleWidgets !== undefined) target.visibleWidgets = visibleWidgets;
    target.updatedAt = now.toISOString();
    return mapWorkspace(target);
  }

  const client = getBiPrismaClient();
  const existing = await client.biWorkspace.findFirst({
    where: { id: input.id, userId },
    select: { id: true },
  });
  if (!existing) return null;
  const row = await client.$transaction(async (tx: any) => {
    if (input.isDefault === true) {
      await tx.biWorkspace.updateMany({
        where: { userId, isDefault: true, id: { not: input.id } },
        data: { isDefault: false },
      });
    }
    return tx.biWorkspace.update({
      where: { id: input.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.isDefault !== undefined ? { isDefault: input.isDefault } : {}),
        ...(layout !== undefined ? { layoutJson: layout as any } : {}),
        ...(visibleWidgets !== undefined ? { visibleWidgets } : {}),
      },
    });
  });
  return mapWorkspace(row);
}

export async function deleteBiWorkspace(userId: string, id: string): Promise<boolean> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const list = demoWorkspaces(state);
    const index = list.findIndex((item) => item.id === id && item.userId === userId);
    if (index < 0) return false;
    list.splice(index, 1);
    for (const bookmark of demoBookmarks(state)) {
      if (bookmark.userId === userId && bookmark.workspaceId === id) bookmark.workspaceId = null;
    }
    return true;
  }
  const client = getBiPrismaClient();
  const existing = await client.biWorkspace.findFirst({
    where: { id, userId },
    select: { id: true },
  });
  if (!existing) return false;
  const deleted = await client.biWorkspace.deleteMany({ where: { id, userId } });
  return deleted.count === 1;
}

/* -------------------------------------------------------------------------- */
/* Bookmarks                                                                  */
/* -------------------------------------------------------------------------- */

export async function listBiBookmarks(userId: string): Promise<BiBookmarkDto[]> {
  if (isDemoMode()) {
    const state = await getDemoState();
    return demoBookmarks(state)
      .filter((item) => item.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((item) => mapBookmark(item));
  }
  const rows = await getBiPrismaClient().biBookmark.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
  });
  return rows.map((row: any) => mapBookmark(row));
}

export async function createBiBookmark(
  userId: string,
  input: BiBookmarkCreateInput,
): Promise<BiBookmarkDto | null> {
  const filters = biPersistedFiltersSchema.parse(input.filters);
  const workspaceId = input.workspaceId ?? null;
  const cameraPreset = safeCameraPreset(input.cameraPreset ?? null);
  const now = new Date();

  if (isDemoMode()) {
    const state = await getDemoState();
    if (workspaceId) {
      const owns = demoWorkspaces(state).some(
        (item) => item.id === workspaceId && item.userId === userId,
      );
      if (!owns) return null;
    }
    const created: DemoBiBookmark = {
      id: `bib-${randomUUID()}`,
      userId,
      workspaceId,
      name: input.name,
      filtersJson: filters,
      cameraPreset,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    demoBookmarks(state).push(created);
    return mapBookmark(created);
  }

  const client = getBiPrismaClient();
  if (workspaceId) {
    const owns = await client.biWorkspace.findFirst({
      where: { id: workspaceId, userId },
      select: { id: true },
    });
    if (!owns) return null;
  }
  const row = await client.biBookmark.create({
    data: {
      userId,
      workspaceId,
      name: input.name,
      filtersJson: filters as any,
      cameraPreset,
    },
  });
  return mapBookmark(row);
}

export async function updateBiBookmark(
  userId: string,
  input: BiBookmarkUpdateInput,
): Promise<BiBookmarkDto | null> {
  const filters = input.filters !== undefined ? biPersistedFiltersSchema.parse(input.filters) : undefined;
  const cameraPreset =
    input.cameraPreset !== undefined ? safeCameraPreset(input.cameraPreset) : undefined;
  const workspaceId = input.workspaceId;

  if (isDemoMode()) {
    const state = await getDemoState();
    const target = demoBookmarks(state).find((item) => item.id === input.id && item.userId === userId);
    if (!target) return null;
    if (typeof workspaceId === "string") {
      const owns = demoWorkspaces(state).some(
        (item) => item.id === workspaceId && item.userId === userId,
      );
      if (!owns) return null;
      target.workspaceId = workspaceId;
    } else if (workspaceId === null) {
      target.workspaceId = null;
    }
    if (input.name !== undefined) target.name = input.name;
    if (filters !== undefined) target.filtersJson = filters;
    if (cameraPreset !== undefined) target.cameraPreset = cameraPreset;
    target.updatedAt = new Date().toISOString();
    return mapBookmark(target);
  }

  const client = getBiPrismaClient();
  const existing = await client.biBookmark.findFirst({
    where: { id: input.id, userId },
    select: { id: true },
  });
  if (!existing) return null;
  if (typeof workspaceId === "string") {
    const owns = await client.biWorkspace.findFirst({
      where: { id: workspaceId, userId },
      select: { id: true },
    });
    if (!owns) return null;
  }
  const row = await client.biBookmark.update({
    where: { id: input.id },
    data: {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(workspaceId !== undefined ? { workspaceId: workspaceId ?? null } : {}),
      ...(filters !== undefined ? { filtersJson: filters as any } : {}),
      ...(cameraPreset !== undefined ? { cameraPreset } : {}),
    },
  });
  return mapBookmark(row);
}

export async function deleteBiBookmark(userId: string, id: string): Promise<boolean> {
  if (isDemoMode()) {
    const state = await getDemoState();
    const list = demoBookmarks(state);
    const index = list.findIndex((item) => item.id === id && item.userId === userId);
    if (index < 0) return false;
    list.splice(index, 1);
    return true;
  }
  const client = getBiPrismaClient();
  const deleted = await client.biBookmark.deleteMany({ where: { id, userId } });
  return deleted.count === 1;
}
