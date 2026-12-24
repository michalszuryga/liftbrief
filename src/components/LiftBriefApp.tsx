"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, api } from "@/lib/client-api";
import { DEMO_NOW_MS, DemoAccount, getDemoAccount } from "@/lib/demo-data";
import { buildSources, configKey } from "@/lib/engine";
import { applyLocally, newRoutineFrom, undoFor } from "@/lib/load";
import {
  BootstrapPayload,
  BriefCard,
  ExerciseConfig,
  ExerciseConfigMap,
  ExerciseEdit,
  HevyRoutine,
  HistoryResponse,
  LoadResponse,
  SessionSource,
} from "@/lib/types";
import { Landing } from "./Landing";
import { LoadItem, LoadResult } from "./LoadSheet";
import { Workspace } from "./Workspace";

const CONFIG_KEY = "liftbrief:config:v2";
const UNDO_KEY = "liftbrief:undo:v1";
const STALE_MS = 10 * 60 * 1000;
const EMPTY_HISTORY: HistoryResponse = {
  historyByTemplate: {},
  templates: {},
  failedIds: [],
};

interface UndoEntry {
  updatedAt: string;
  edits: ExerciseEdit[];
}
type UndoMap = Record<string, UndoEntry>;

function readStore<T extends object>(key: string): T {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    return (value && typeof value === "object" ? value : {}) as T;
  } catch {
    return {} as T;
  }
}

function writeStore(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private mode or full storage: settings just last for this visit.
  }
}

const textOf = (err: unknown) =>
  err instanceof Error ? err.message : "Something went wrong. Try again.";

export function LiftBriefApp({
  signedIn,
  canConnect,
  initialError,
}: {
  signedIn: boolean;
  canConnect: boolean;
  initialError: string | null;
}) {
  const [view, setView] = useState<"landing" | "loading" | "app">(
    signedIn ? "loading" : "landing"
  );
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [demoId, setDemoId] = useState<DemoAccount["id"]>("routines");
  const [history, setHistory] = useState<HistoryResponse>(EMPTY_HISTORY);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialError);
  const [configs, setConfigs] = useState<ExerciseConfigMap>({});
  const [customWeights, setCustomWeights] = useState<Record<string, number>>({});
  const [undo, setUndo] = useState<UndoMap>({});
  const [refreshing, setRefreshing] = useState(false);
  /** Connected, but the first load failed: offer another try, not another sign-in. */
  const [canRetry, setCanRetry] = useState(false);
  const [nowMs, setNowMs] = useState(DEMO_NOW_MS);
  const loadedAt = useRef(0);
  const started = useRef(false);
  /** Past sets being fetched, so no exercise is asked for twice. */
  const pending = useRef({ epoch: 0, ids: new Set<string>() });

  const isDemo = data?.mode === "demo";

  const loadAccount = useCallback(async () => {
    const payload = await api<BootstrapPayload>("/api/hevy/bootstrap");
    loadedAt.current = Date.now();
    pending.current = { epoch: pending.current.epoch + 1, ids: new Set() };
    setData(payload);
    setHistory(EMPTY_HISTORY);
    setHistoryError(null);
    setCustomWeights({});
    setNowMs(Date.now());
    setError(null);
    setView("app");
  }, []);

  const enter = useCallback(async () => {
    setCanRetry(false);
    setView("loading");
    try {
      await loadAccount();
    } catch (err) {
      setError(textOf(err));
      setCanRetry(!(err instanceof ApiError && err.status === 401));
      setView("landing");
    }
  }, [loadAccount]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // Drop ?auth_error=... so a reload does not repeat an old message.
    if (window.location.search) window.history.replaceState(null, "", "/");
    async function start() {
      await Promise.resolve();
      setConfigs(readStore<ExerciseConfigMap>(CONFIG_KEY));
      if (!signedIn) return;
      setUndo(readStore<UndoMap>(UNDO_KEY));
      await enter();
    }
    void start();
  }, [signedIn, enter]);

  /** The session is gone: say so on the page that has the Connect button. */
  const signedOut = useCallback((err: unknown) => {
    if (!(err instanceof ApiError) || err.status !== 401) return false;
    setError(err.message);
    setCanRetry(false);
    setView("landing");
    return true;
  }, []);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await loadAccount();
    } catch (err) {
      if (!signedOut(err)) setError(textOf(err));
    } finally {
      setRefreshing(false);
    }
  }, [loadAccount, signedOut]);

  // Coming back after a workout should show the new numbers without a tap.
  useEffect(() => {
    if (view !== "app" || isDemo) return;
    const onVisible = () => {
      const stale = Date.now() - loadedAt.current > STALE_MS;
      const busy = document.querySelector("dialog[open]");
      if (document.visibilityState === "visible" && stale && !busy) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [view, isDemo, refresh]);

  const sources = useMemo(
    () => (data ? buildSources(data.routines, data.recentWorkouts) : []),
    [data]
  );

  const requestHistory = useCallback(async (wanted: string[]) => {
    const { epoch, ids: busy } = pending.current;
    const ids = wanted.filter((id) => !busy.has(id));
    if (ids.length === 0) return;
    ids.forEach((id) => busy.add(id));
    try {
      const res = await api<HistoryResponse>("/api/hevy/history", { templateIds: ids });
      if (pending.current.epoch !== epoch) return; // Refreshed meanwhile.
      setHistory((prev) => ({
        historyByTemplate: { ...prev.historyByTemplate, ...res.historyByTemplate },
        templates: { ...prev.templates, ...res.templates },
        failedIds: [
          ...prev.failedIds.filter((id) => !ids.includes(id)),
          ...res.failedIds,
        ],
      }));
      setHistoryError(null);
    } catch (err) {
      if (pending.current.epoch === epoch && !signedOut(err)) setHistoryError(textOf(err));
    } finally {
      ids.forEach((id) => busy.delete(id));
    }
  }, [signedOut]);

  function openDemo(id: DemoAccount["id"]) {
    const demo = getDemoAccount(id);
    setDemoId(id);
    setData(demo.bootstrap);
    setHistory({
      historyByTemplate: demo.historyByTemplate,
      templates: demo.templates,
      failedIds: [],
    });
    setHistoryError(null);
    setCustomWeights({});
    setUndo({});
    setNowMs(DEMO_NOW_MS);
    setError(null);
    setView("app");
    window.scrollTo(0, 0);
  }

  async function leave() {
    if (!isDemo) {
      try {
        await fetch("/api/auth/logout", { method: "POST" });
      } catch {
        setError("Could not disconnect while offline. Try again.");
        return;
      }
      try {
        localStorage.removeItem(UNDO_KEY);
        localStorage.removeItem(CONFIG_KEY);
      } catch {
        // Nothing stored.
      }
      setConfigs({});
    }
    setData(null);
    setHistory(EMPTY_HISTORY);
    setUndo({});
    setError(null);
    setView("landing");
    window.scrollTo(0, 0);
  }

  function saveConfigs(update: (prev: ExerciseConfigMap) => ExerciseConfigMap) {
    setConfigs((prev) => {
      const next = update(prev);
      if (!isDemo) writeStore(CONFIG_KEY, next);
      return next;
    });
  }

  function changeConfig(
    source: SessionSource,
    card: BriefCard,
    config: ExerciseConfig | null
  ) {
    const key = configKey(source, card.templateId);
    saveConfigs((prev) => {
      const next = { ...prev };
      if (config) next[key] = config;
      else delete next[key];
      return next;
    });
  }

  function changeWeight(card: BriefCard, weight: number | null) {
    setCustomWeights((prev) => {
      const next = { ...prev };
      if (weight === null) delete next[card.key];
      else next[card.key] = weight;
      return next;
    });
  }

  function storeRoutine(routine: HevyRoutine, undoEntry: UndoEntry | null) {
    setData((prev) =>
      prev
        ? {
            ...prev,
            routines: prev.routines.map((r) => (r.id === routine.id ? routine : r)),
          }
        : prev
    );
    setUndo((prev) => {
      const next = { ...prev };
      if (undoEntry) next[routine.id] = undoEntry;
      else delete next[routine.id];
      if (!isDemo) writeStore(UNDO_KEY, next);
      return next;
    });
  }

  async function applyEdits(
    routine: HevyRoutine,
    expectedUpdatedAt: string,
    edits: ExerciseEdit[],
    keepUndo: boolean
  ): Promise<LoadResult> {
    if (isDemo) {
      const next = applyLocally(routine, edits, new Date().toISOString());
      storeRoutine(
        next,
        keepUndo ? { updatedAt: next.updated_at, edits: undoFor(routine, edits) } : null
      );
      return { ok: true, verified: true };
    }
    try {
      const res = await api<LoadResponse>("/api/hevy/load", {
        routineId: routine.id,
        expectedUpdatedAt,
        edits,
      });
      storeRoutine(
        res.routine,
        keepUndo ? { updatedAt: res.routine.updated_at, edits: res.undo } : null
      );
      return { ok: true, verified: res.verified };
    } catch (err) {
      if (err instanceof ApiError && err.code === "routine_changed") {
        void refresh();
        return {
          ok: false,
          outdated: true,
          error: keepUndo
            ? "This routine was just changed in Hevy. Here is the new version, check it and load again."
            : "You changed this routine in Hevy after loading, so there is nothing to undo. Your edit is safe.",
        };
      }
      signedOut(err);
      return { ok: false, error: textOf(err) };
    }
  }

  async function load(source: SessionSource, items: LoadItem[]): Promise<LoadResult> {
    const routine = data?.routines.find((r) => r.id === source.id);
    if (!routine) return { ok: false, error: "This routine is gone. Refresh and try again." };

    // Once we write 9/9/9, a "9 to 12" plan would read as "always 9". Remember it.
    saveConfigs((prev) => {
      const next = { ...prev };
      for (const { card } of items) {
        const planned = card.plannedSets;
        const inferred = planned.every(
          (s) => !s.range && s.reps && s.weightKg === planned[0].weightKg
        );
        if (!inferred || !card.range || card.range.min === card.range.max) continue;
        const key = configKey(source, card.templateId);
        next[key] = { ...next[key], range: next[key]?.range ?? card.range };
      }
      return next;
    });
    return applyEdits(routine, routine.updated_at, items.map((i) => i.edit), true);
  }

  async function saveAsRoutine(
    source: SessionSource,
    cards: BriefCard[],
    withNote: boolean
  ): Promise<LoadResult> {
    if (!data) return { ok: false, error: "Nothing to save." };
    if (isDemo) return { ok: true, verified: true };
    const routine = newRoutineFrom(
      source.title,
      cards,
      source.exercises.map((e) => e.supersetId),
      data.user.weight_unit,
      withNote
    );
    try {
      await api("/api/hevy/routines", { routine });
      // Show the new routine next, so a second tap cannot save it twice.
      void refresh();
      return { ok: true, verified: true };
    } catch (err) {
      signedOut(err);
      return { ok: false, error: textOf(err) };
    }
  }

  async function undoLoad(source: SessionSource): Promise<LoadResult> {
    const routine = data?.routines.find((r) => r.id === source.id);
    const entry = undo[source.id];
    if (!routine || !entry) return { ok: false, error: "There is nothing to undo." };
    return applyEdits(routine, entry.updatedAt, entry.edits, false);
  }

  if (view === "app" && data) {
    return (
      <Workspace
        key={isDemo ? demoId : data.user.id}
        data={data}
        demoId={isDemo ? demoId : null}
        sources={sources}
        history={history}
        historyError={historyError}
        requestHistory={requestHistory}
        configs={configs}
        customWeights={customWeights}
        nowMs={nowMs}
        error={error}
        onDismissError={() => setError(null)}
        refreshing={refreshing}
        onRefresh={refresh}
        onDemo={openDemo}
        onLeave={leave}
        connectHref={canConnect ? "/api/auth/login" : null}
        onConfig={changeConfig}
        onWeight={changeWeight}
        onLoad={load}
        onSaveAsRoutine={saveAsRoutine}
        onUndo={undoLoad}
        undoIds={data.routines
          .filter((r) => undo[r.id]?.updatedAt === r.updated_at)
          .map((r) => r.id)}
      />
    );
  }

  return (
    <Landing
      loading={view === "loading"}
      canConnect={canConnect}
      error={error}
      onDemo={() => openDemo("routines")}
      onRetry={canRetry ? () => void enter() : null}
    />
  );
}
