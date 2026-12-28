"use client";

import * as React from "react";
import useSWR from "swr";
import {
  Bookmark,
  Check,
  GripVertical,
  LayoutGrid,
  Loader2,
  RotateCcw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deleteJson, patchJson, postJson } from "@/lib/client";
import { useI18n } from "@/lib/i18n/provider";
import type { BiDataset } from "@/lib/bi/dataset";
import {
  BI_WIDGET_IDS,
  createDefaultBiLayouts,
  pickPersistedBiFilters,
  type BiBookmarkCreateInput,
  type BiCameraPreset,
  type BiLayoutItem,
  type BiLayouts,
  type BiPersistedFilters,
  type BiWidgetId,
} from "@/lib/bi/filter-schema";
import { validateBiLayouts } from "@/lib/bi/layout-validation";
import { ensureLayoutsForWidgets } from "@/lib/bi/layout-validation";
import { BiCanvas } from "./bi-canvas";
import { BiFilterProvider, useBiFilters } from "./bi-filter-provider";
import { BiFilterChips, BiSlicerPanel } from "./bi-slicers";
import { BiQaBar } from "./visuals/bi-qa-bar";

type WorkspaceDto = {
  id: string;
  name: string;
  isDefault: boolean;
  layout: BiLayouts;
  visibleWidgets: BiWidgetId[];
  createdAt: string;
  updatedAt: string;
};

type BookmarkDto = {
  id: string;
  workspaceId: string | null;
  name: string;
  filters: BiPersistedFilters;
  cameraPreset: BiCameraPreset | null;
  createdAt: string;
  updatedAt: string;
};

type SaveStatus = "idle" | "saving" | "saved" | "error";

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`http_${response.status}`);
  return (await response.json()) as T;
}

function BiStudioInner() {
  const { t } = useI18n();
  const { filters, applyBookmarkFilters, cameraRequest, setCameraPreset } = useBiFilters();
  const [layouts, setLayouts] = React.useState<BiLayouts>(() => createDefaultBiLayouts());
  const [visibleWidgets, setVisibleWidgets] = React.useState<BiWidgetId[]>(() => [...BI_WIDGET_IDS]);
  const [editMode, setEditMode] = React.useState(false);
  const [saveStatus, setSaveStatus] = React.useState<SaveStatus>("idle");
  const [notice, setNotice] = React.useState<string>("");
  const [mobileSlicersOpen, setMobileSlicersOpen] = React.useState(false);
  const [bookmarkName, setBookmarkName] = React.useState("");
  const [bookmarkMessage, setBookmarkMessage] = React.useState("");
  const [bookmarkError, setBookmarkError] = React.useState(false);
  const [activeWorkspaceId, setActiveWorkspaceId] = React.useState<string | null>(null);

  const dirtyRef = React.useRef(false);
  const loadedKeyRef = React.useRef<string | null>(null);
  const layoutsRef = React.useRef(layouts);
  const visibleRef = React.useRef(visibleWidgets);
  layoutsRef.current = layouts;
  visibleRef.current = visibleWidgets;

  const {
    data: workspacesPayload,
    error: workspacesError,
    isLoading: workspacesLoading,
    mutate: mutateWorkspaces,
  } = useSWR<{ workspaces: WorkspaceDto[] }>("/api/bi/workspaces", fetchJson, {
    revalidateOnFocus: false,
  });
  const {
    data: bookmarksPayload,
    mutate: mutateBookmarks,
  } = useSWR<{ bookmarks: BookmarkDto[] }>("/api/bi/bookmarks", fetchJson, {
    revalidateOnFocus: false,
  });

  const workspaces = React.useMemo(
    () => workspacesPayload?.workspaces ?? [],
    [workspacesPayload],
  );
  const bookmarks = React.useMemo(
    () => bookmarksPayload?.bookmarks ?? [],
    [bookmarksPayload],
  );
  const defaultWorkspace =
    workspaces.find((workspace) => workspace.isDefault) ?? workspaces[0] ?? null;
  const activeWorkspace =
    workspaces.find((workspace) => workspace.id === activeWorkspaceId) ?? null;

  React.useEffect(() => {
    if (activeWorkspaceId && workspaces.some((workspace) => workspace.id === activeWorkspaceId)) return;
    if (defaultWorkspace) setActiveWorkspaceId(defaultWorkspace.id);
  }, [activeWorkspaceId, defaultWorkspace, workspaces]);

  React.useEffect(() => {
    if (!activeWorkspace) return;
    const key = `${activeWorkspace.id}:${activeWorkspace.updatedAt}`;
    if (loadedKeyRef.current === key) return;
    const isNewWorkspace = !loadedKeyRef.current?.startsWith(`${activeWorkspace.id}:`);
    loadedKeyRef.current = key;
    const validLayout = validateBiLayouts(activeWorkspace.layout) ?? createDefaultBiLayouts();
    const safeVisible = activeWorkspace.visibleWidgets.length > 0 ? activeWorkspace.visibleWidgets : [...BI_WIDGET_IDS];
    setLayouts(ensureLayoutsForWidgets(validLayout, safeVisible));
    setVisibleWidgets(safeVisible);
    dirtyRef.current = false;
    if (isNewWorkspace) setEditMode(false);
  }, [activeWorkspace]);

  const saveWorkspace = React.useCallback(
    async (nextLayouts: BiLayouts, nextVisible: BiWidgetId[], options?: { silent?: boolean }) => {
      const validated = validateBiLayouts(nextLayouts);
      if (!validated) {
        setSaveStatus("error");
        setNotice(t("bi.canvas.layoutError"));
        return;
      }
      const safeVisible = nextVisible.length > 0 ? nextVisible : [...BI_WIDGET_IDS];
      dirtyRef.current = false;
      if (!options?.silent) setSaveStatus("saving");
      setNotice("");
      try {
        let response: { workspace: WorkspaceDto };
        if (activeWorkspaceId) {
          response = await patchJson<{ workspace: WorkspaceDto }>("/api/bi/workspaces", {
            id: activeWorkspaceId,
            layout: validated,
            visibleWidgets: safeVisible,
          });
        } else {
          response = await postJson<{ workspace: WorkspaceDto }>("/api/bi/workspaces", {
            name: t("bi.workspace.defaultName"),
            isDefault: true,
            layout: validated,
            visibleWidgets: safeVisible,
          });
        }
        const saved = response.workspace;
        await mutateWorkspaces(
          (current) => {
            const list = current?.workspaces ?? [];
            const exists = list.some((workspace) => workspace.id === saved.id);
            return {
              workspaces: exists
                ? list.map((workspace) => (workspace.id === saved.id ? saved : workspace))
                : [...list, saved],
            };
          },
          { revalidate: false },
        );
        loadedKeyRef.current = `${saved.id}:${saved.updatedAt}`;
        setActiveWorkspaceId(saved.id);
        setLayouts(saved.layout);
        setVisibleWidgets(saved.visibleWidgets);
        setSaveStatus("saved");
        setNotice(t("bi.canvas.saved"));
      } catch {
        dirtyRef.current = true;
        setSaveStatus("error");
        setNotice(t("bi.canvas.layoutError"));
      }
    },
    [activeWorkspaceId, mutateWorkspaces, t],
  );
  const saveWorkspaceRef = React.useRef(saveWorkspace);
  saveWorkspaceRef.current = saveWorkspace;

  // Salvamento debounced do layout enquanto o modo de edição está ativo.
  React.useEffect(() => {
    if (!editMode || !dirtyRef.current || workspacesLoading) return;
    const timer = setTimeout(() => {
      if (!dirtyRef.current) return;
      void saveWorkspaceRef.current(layoutsRef.current, visibleRef.current, { silent: true });
    }, 1200);
    return () => clearTimeout(timer);
  }, [editMode, layouts, visibleWidgets, workspacesLoading]);

  const handleLayoutChange = React.useCallback(
    (breakpoint: "lg" | "md", nextLayout: BiLayoutItem[]) => {
      if (!editMode) return;
      if (JSON.stringify(layouts[breakpoint]) === JSON.stringify(nextLayout)) return;
      dirtyRef.current = true;
      setSaveStatus("idle");
      setNotice("");
      setLayouts((previous) => ({ ...previous, [breakpoint]: nextLayout }));
    },
    [editMode, layouts],
  );

  const toggleWidget = React.useCallback(
    (widgetId: BiWidgetId) => {
      if (visibleWidgets.includes(widgetId)) {
        if (visibleWidgets.length <= 1) return;
        const next = visibleWidgets.filter((id) => id !== widgetId);
        setVisibleWidgets(next);
      } else {
        const next = BI_WIDGET_IDS.filter((id) => visibleWidgets.includes(id) || id === widgetId);
        setVisibleWidgets(next);
        setLayouts((previous) => ensureLayoutsForWidgets(previous, next));
      }
      dirtyRef.current = true;
      setSaveStatus("idle");
      setNotice("");
    },
    [visibleWidgets],
  );

  const showAllWidgets = React.useCallback(() => {
    const all = [...BI_WIDGET_IDS];
    setVisibleWidgets(all);
    setLayouts((previous) => ensureLayoutsForWidgets(previous, all));
    dirtyRef.current = true;
    setSaveStatus("idle");
    setNotice("");
  }, []);

  const hideWidget = React.useCallback(
    (widgetId: BiWidgetId) => {
      toggleWidget(widgetId);
    },
    [toggleWidget],
  );

  const restoreDefault = React.useCallback(async () => {
    const defaults = createDefaultBiLayouts();
    const all = [...BI_WIDGET_IDS];
    setLayouts(defaults);
    setVisibleWidgets(all);
    dirtyRef.current = true;
    await saveWorkspace(defaults, all);
    setNotice(t("bi.canvas.resetDone"));
  }, [saveWorkspace, t]);

  const toggleEditMode = () => {
    if (editMode) {
      if (dirtyRef.current) void saveWorkspace(layoutsRef.current, visibleRef.current);
      setEditMode(false);
    } else {
      setEditMode(true);
      setNotice("");
      setSaveStatus("idle");
    }
  };

  const saveBookmark = async () => {
    setBookmarkError(false);
    setBookmarkMessage("");
    const name = bookmarkName.trim();
    if (!name) {
      setBookmarkError(true);
      setBookmarkMessage(t("bi.workspace.nameRequired"));
      return;
    }
    const validWorkspaceId =
      activeWorkspaceId && workspaces.some((workspace) => workspace.id === activeWorkspaceId)
        ? activeWorkspaceId
        : null;
    const payload: BiBookmarkCreateInput = {
      name: name.slice(0, 40),
      workspaceId: validWorkspaceId,
      filters: pickPersistedBiFilters(filters),
      cameraPreset: cameraRequest.preset,
    };
    try {
      const response = await postJson<{ bookmark: BookmarkDto }>("/api/bi/bookmarks", payload);
      await mutateBookmarks(
        (current) => ({
          bookmarks: [response.bookmark, ...(current?.bookmarks ?? []).filter((item) => item.id !== response.bookmark.id)],
        }),
        { revalidate: false },
      );
      setBookmarkName("");
      setBookmarkMessage(t("bi.workspace.bookmarkSaved"));
    } catch {
      setBookmarkError(true);
      setBookmarkMessage(t("bi.workspace.error"));
    }
  };

  const applyBookmark = (bookmark: BookmarkDto) => {
    applyBookmarkFilters(bookmark.filters);
    if (bookmark.cameraPreset) setCameraPreset(bookmark.cameraPreset);
    setBookmarkMessage(t("bi.workspace.applied", { name: bookmark.name }));
    setBookmarkError(false);
  };

  const removeBookmark = async (bookmark: BookmarkDto) => {
    try {
      await deleteJson("/api/bi/bookmarks", { id: bookmark.id });
      await mutateBookmarks(
        (current) => ({
          bookmarks: (current?.bookmarks ?? []).filter((item) => item.id !== bookmark.id),
        }),
        { revalidate: false },
      );
      setBookmarkMessage("");
      setBookmarkError(false);
    } catch {
      setBookmarkError(true);
      setBookmarkMessage(t("bi.workspace.error"));
    }
  };

  const slicerProps = {
    visibleWidgets,
    onToggleWidget: toggleWidget,
    onShowAllWidgets: showAllWidgets,
    onCloseMobile: () => setMobileSlicersOpen(false),
  };

  return (
    <section
      id="bi-studio"
      data-testid="bi-studio"
      className="scroll-mt-24 space-y-3"
      aria-label={t("bi.title")}
    >
      <div className="bento-glass rounded-3xl border border-border/60 p-4 shadow-soft print:border-0 print:shadow-none">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight sm:text-2xl">
                <LayoutGrid className="size-5 text-primary" aria-hidden="true" />
                {t("bi.title")}
              </h2>
              <Badge variant="success" className="gap-1 text-[10px]">
                <ShieldCheck className="size-3" aria-hidden="true" />
                {t("bi.badge.lgpd")}
              </Badge>
              <Badge variant="outline" className="gap-1 text-[10px]">
                <Sparkles className="size-3" aria-hidden="true" />
                {t("bi.badge.local")}
              </Badge>
            </div>
            <p className="mt-1 max-w-4xl text-xs leading-relaxed text-muted-foreground sm:text-sm">
              {t("bi.subtitle")}
            </p>
          </div>

          <div className="flex flex-col items-start gap-2 print-hide xl:items-end">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={editMode ? "default" : "outline"}
                className="hidden h-8 gap-1.5 text-[11px] md:inline-flex"
                onClick={toggleEditMode}
                aria-pressed={editMode}
                data-testid="bi-edit-layout-toggle"
              >
                {editMode ? (
                  <Check className="size-3.5" aria-hidden="true" />
                ) : (
                  <GripVertical className="size-3.5" aria-hidden="true" />
                )}
                {editMode ? t("bi.canvas.doneEditing") : t("bi.canvas.editLayout")}
              </Button>
              {editMode ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="hidden h-8 gap-1.5 text-[11px] md:inline-flex"
                    onClick={() => void saveWorkspace(layoutsRef.current, visibleRef.current)}
                    disabled={saveStatus === "saving"}
                    data-testid="bi-save-layout"
                  >
                    {saveStatus === "saving" ? (
                      <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
                    ) : (
                      <Save className="size-3.5" aria-hidden="true" />
                    )}
                    {saveStatus === "saving" ? t("bi.canvas.saving") : t("bi.canvas.saveLayout")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="hidden h-8 gap-1.5 text-[11px] md:inline-flex"
                    onClick={() => void restoreDefault()}
                    data-testid="bi-restore-layout"
                  >
                    <RotateCcw className="size-3.5" aria-hidden="true" />
                    {t("bi.canvas.restoreDefault")}
                  </Button>
                </>
              ) : null}
              {saveStatus !== "idle" || notice ? (
                <span
                  className={
                    saveStatus === "error"
                      ? "text-[10px] font-medium text-rose-700 dark:text-rose-300"
                      : "text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
                  }
                  role="status"
                  data-testid="bi-layout-status"
                >
                  {saveStatus === "saving" ? t("bi.canvas.saving") : notice || (saveStatus === "saved" ? t("bi.canvas.saved") : "")}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <label htmlFor="bi-bookmark-name" className="sr-only">
                {t("bi.workspace.bookmarkName")}
              </label>
              <Input
                id="bi-bookmark-name"
                value={bookmarkName}
                onChange={(event) => setBookmarkName(event.target.value.slice(0, 40))}
                placeholder={t("bi.workspace.bookmarkPlaceholder")}
                maxLength={40}
                className="h-8 w-44 text-[11px]"
                data-testid="bi-bookmark-name"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 text-[11px]"
                onClick={() => void saveBookmark()}
                data-testid="bi-bookmark-save"
              >
                <Bookmark className="size-3.5" aria-hidden="true" />
                {t("bi.workspace.saveBookmark")}
              </Button>
            </div>

            {bookmarkMessage ? (
              <p
                className={
                  bookmarkError
                    ? "text-[10px] font-medium text-rose-700 dark:text-rose-300"
                    : "text-[10px] font-medium text-emerald-700 dark:text-emerald-300"
                }
                role="status"
                data-testid="bi-bookmark-message"
              >
                {bookmarkMessage}
              </p>
            ) : null}

            <div className="flex max-w-full flex-wrap items-center gap-1" data-testid="bi-bookmarks">
              {bookmarks.length === 0 ? (
                <span className="text-[10px] text-muted-foreground">{t("bi.workspace.noBookmarks")}</span>
              ) : (
                bookmarks.map((bookmark) => (
                  <span
                    key={bookmark.id}
                    className="inline-flex max-w-full items-center gap-0.5 rounded-full border border-border/70 bg-background/70 pl-2 pr-0.5 text-[10px]"
                    data-testid={`bi-bookmark-item-${bookmark.id}`}
                  >
                    <button
                      type="button"
                      onClick={() => applyBookmark(bookmark)}
                      className="max-w-[160px] truncate py-0.5 font-medium hover:text-primary"
                      aria-label={t("bi.workspace.applyBookmark", { name: bookmark.name })}
                      data-testid={`bi-bookmark-apply-${bookmark.id}`}
                    >
                      {bookmark.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => void removeBookmark(bookmark)}
                      className="rounded-full p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                      aria-label={t("bi.workspace.deleteBookmark", { name: bookmark.name })}
                      data-testid={`bi-bookmark-delete-${bookmark.id}`}
                    >
                      <Trash2 className="size-3" aria-hidden="true" />
                    </button>
                  </span>
                ))
              )}
            </div>
          </div>
        </div>

        {workspacesError ? (
          <Alert variant="warning" className="mt-3 py-2 text-[11px]" data-testid="bi-workspace-error">
            {t("bi.workspace.error")}
          </Alert>
        ) : null}
        {notice && saveStatus === "error" ? (
          <p className="mt-2 text-[10px] text-rose-700 dark:text-rose-300" role="alert">
            {notice}
          </p>
        ) : null}
        <p className="mt-2 text-[10px] text-muted-foreground md:hidden print-hide">{t("bi.canvas.mobileReadOnly")}</p>
      </div>

      <BiQaBar />

      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <BiFilterChips />
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-9 shrink-0 gap-1.5 text-[11px] lg:hidden"
          onClick={() => setMobileSlicersOpen(true)}
          data-testid="bi-slicer-open"
        >
          <SlidersHorizontal className="size-3.5" aria-hidden="true" />
          {t("bi.slicer.open")}
        </Button>
      </div>

      <div className="grid min-w-0 gap-3 lg:grid-cols-[236px_minmax(0,1fr)]">
        <aside className="hidden min-w-0 lg:block print:hidden">
          <div className="sticky top-20 max-h-[calc(100vh-6rem)] overflow-hidden rounded-2xl border border-border/60 bg-card/85 shadow-soft backdrop-blur-sm">
            <BiSlicerPanel {...slicerProps} onCloseMobile={undefined} />
          </div>
        </aside>
        <div className="min-w-0">
          <BiCanvas
            visibleWidgets={visibleWidgets}
            layouts={layouts}
            editMode={editMode}
            onLayoutChange={handleLayoutChange}
            onHideWidget={hideWidget}
          />
        </div>
      </div>

      {mobileSlicersOpen ? (
        <div className="fixed inset-0 z-[70] lg:hidden" role="dialog" aria-modal="true" aria-label={t("bi.slicer.title")}>
          <button
            type="button"
            className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm"
            aria-label={t("bi.slicer.close")}
            onClick={() => setMobileSlicersOpen(false)}
          />
          <div
            className="absolute inset-y-0 right-0 w-[min(22rem,90vw)] border-l bg-card shadow-2xl"
            data-testid="bi-slicer-drawer"
          >
            <BiSlicerPanel {...slicerProps} />
          </div>
        </div>
      ) : null}
    </section>
  );
}

export function BiStudio({ dataset }: { dataset: BiDataset }) {
  return (
    <BiFilterProvider dataset={dataset}>
      <BiStudioInner />
    </BiFilterProvider>
  );
}
