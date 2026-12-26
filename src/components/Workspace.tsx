"use client";

import { ArrowLeft, Loader2, RefreshCw } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { DEMO_ACCOUNTS, DemoAccount } from "@/lib/demo-data";
import { buildBriefing } from "@/lib/briefing";
import { buildCards, lastDoneDaysAgo, suggestNext } from "@/lib/engine";
import { buildShareText } from "@/lib/export";
import { editFor } from "@/lib/load";
import {
  BootstrapPayload,
  BriefCard,
  ExerciseConfig,
  ExerciseConfigMap,
  HistoryResponse,
  SessionSource,
} from "@/lib/types";
import { BriefingView } from "./BriefingView";
import { ExerciseCard } from "./ExerciseCard";
import { LoadItem, LoadResult, LoadSheet } from "./LoadSheet";
import { RoutineList } from "./RoutineList";

interface WorkspaceProps {
  data: BootstrapPayload;
  demoId: DemoAccount["id"] | null;
  sources: SessionSource[];
  history: HistoryResponse;
  historyError: string | null;
  requestHistory: (ids: string[]) => Promise<void>;
  configs: ExerciseConfigMap;
  customWeights: Record<string, number>;
  nowMs: number;
  error: string | null;
  onDismissError: () => void;
  refreshing: boolean;
  onRefresh: () => void;
  onDemo: (id: DemoAccount["id"]) => void;
  onLeave: () => void;
  connectHref: string | null;
  onConfig: (s: SessionSource, c: BriefCard, config: ExerciseConfig | null) => void;
  onWeight: (c: BriefCard, weight: number | null) => void;
  onLoad: (s: SessionSource, items: LoadItem[]) => Promise<LoadResult>;
  onSaveAsRoutine: (s: SessionSource, c: BriefCard[], note: boolean) => Promise<LoadResult>;
  onUndo: (s: SessionSource) => Promise<LoadResult>;
  undoIds: string[];
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Marks the history entry of an open plan on phones. */
const PLAN_STATE = "liftbriefPlan";

export function Workspace(props: WorkspaceProps) {
  const { data, sources, history, historyError, requestHistory, nowMs } = props;
  const unit = data.user.weight_unit;
  const isDemo = props.demoId !== null;

  const [pickedId, setPickedId] = useState<string | null>(null);
  /**
   * Phones start on the list: a guess at the next routine is easy to load by
   * mistake. Large screens show list and plan side by side, and the sample
   * account opens on a plan because that is what it is there to show.
   */
  const [listOpen, setListOpen] = useState(!isDemo && sources.length > 1);
  /** Changes on every opening, so the sheet always starts fresh. */
  const [loadSheet, setLoadSheet] = useState<{ open: boolean; run: number }>({
    open: false,
    run: 0,
  });
  /** What the sheet was opened with. Loading changes the routine underneath it. */
  const [frozen, setFrozen] = useState<LoadItem[]>([]);
  const [withNote, setWithNote] = useState(true);
  /** Not remembered on purpose: counting one trip must not count the next one. */
  const [countOtherGyms, setCountOtherGyms] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [undoing, setUndoing] = useState(false);

  const suggestion = useMemo(
    () => suggestNext(sources, data.recentWorkouts),
    [sources, data.recentWorkouts]
  );
  const source =
    sources.find((s) => s.id === pickedId) ??
    sources.find((s) => s.id === suggestion?.id) ??
    sources[0] ??
    null;

  const choices = useMemo(
    () =>
      sources.map((s) => ({
        source: s,
        lastDone: lastDoneDaysAgo(s, data.recentWorkouts, nowMs),
      })),
    [sources, data.recentWorkouts, nowMs]
  );

  const missing = useMemo(() => {
    if (!source) return [];
    const ids = source.exercises.map((e) => e.templateId);
    return [...new Set(ids)].filter(
      (id) => !(id in history.historyByTemplate) && !history.failedIds.includes(id)
    );
  }, [source, history]);

  useEffect(() => {
    if (missing.length > 0 && !historyError) void requestHistory(missing);
  }, [missing, historyError, requestHistory]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 7000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    // Swiping back from a plan returns to the list instead of leaving the app.
    const onPop = (e: PopStateEvent) => setListOpen(!e.state?.[PLAN_STATE]);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const ready = missing.length === 0;
  const cards = useMemo(
    () =>
      source && ready
        ? buildCards({
            source,
            historyByTemplate: history.historyByTemplate,
            templates: history.templates,
            failedIds: history.failedIds,
            recentWorkouts: data.recentWorkouts,
            pinnedNotes: data.pinnedNotes,
            configs: props.configs,
            customWeights: props.customWeights,
            countOtherGyms,
            unit,
            nowMs,
          })
        : [],
    [source, ready, history, data, props.configs, props.customWeights, countOtherGyms, unit, nowMs]
  );

  const isNewRoutine = source?.kind === "workout";
  const routine = data.routines.find((r) => r.id === source?.id);
  const items: LoadItem[] = useMemo(() => {
    if (isNewRoutine) {
      return cards.map((card) => ({
        card,
        edit: { position: card.position, templateId: card.templateId, sets: [] },
      }));
    }
    if (!routine) return [];
    return cards.flatMap((card) => {
      const edit = editFor(card, routine, unit, withNote);
      return edit ? [{ card, edit }] : [];
    });
  }, [cards, routine, unit, withNote, isNewRoutine]);

  const canUndo = Boolean(source && props.undoIds.includes(source.id));
  const failedHere =
    source?.exercises.filter((e) => history.failedIds.includes(e.templateId)) ?? [];

  function pick(id: string) {
    setPickedId(id);
    setCountOtherGyms(false);
    if (listOpen && !window.matchMedia("(min-width: 1024px)").matches) {
      window.history.pushState({ ...window.history.state, [PLAN_STATE]: true }, "");
    }
    setListOpen(false);
    window.scrollTo(0, 0);
  }

  function leave() {
    // Disconnecting clears this browser, and the way back goes with it.
    const losesUndo = !isDemo && props.undoIds.length > 0;
    if (losesUndo && !window.confirm("Disconnect? You can no longer undo what you loaded.")) return;
    props.onLeave();
  }

  function openList() {
    if (window.history.state?.[PLAN_STATE]) window.history.back();
    else setListOpen(true);
    window.scrollTo(0, 0);
  }

  async function share() {
    if (!source) return;
    const text = buildShareText({
      title: source.title,
      cards,
      recentWorkouts: data.recentWorkouts,
      unit,
      nowMs,
    });
    setToast(
      (await copyText(text))
        ? "Copied. Paste it to your coach, ChatGPT or Claude."
        : "Your browser blocked copying. Allow clipboard access and try again."
    );
  }

  /** The sheet lists changes to a routine that no longer looks like that. */
  async function closeIfOutdated(action: Promise<LoadResult>): Promise<LoadResult> {
    const result = await action;
    if (!result.ok && result.outdated) {
      setLoadSheet((s) => ({ ...s, open: false }));
      setToast(result.error);
    }
    return result;
  }

  async function undo() {
    if (!source) return;
    setUndoing(true);
    const result = await props.onUndo(source);
    setUndoing(false);
    setToast(result.ok ? `${source.title} is back to how it was.` : result.error);
  }

  const routineList = (activeId: string | null) => (
    <RoutineList
      choices={choices}
      activeId={activeId}
      suggestedId={suggestion?.why ? suggestion.id : null}
      loadedIds={props.undoIds}
      truncated={data.routinesTruncated}
      onPick={pick}
    />
  );

  return (
    <div className="mx-auto max-w-5xl px-5 lg:px-8">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-4">
        <span className="cast text-lg">LiftBrief</span>
        <nav aria-label="Account" className="flex items-center gap-4 text-sm">
          {!isDemo && (
            <button
              type="button"
              onClick={props.onRefresh}
              disabled={props.refreshing}
              className="-mx-2 -my-3 inline-flex items-center gap-1.5 px-2 py-3"
            >
              <RefreshCw
                className={`size-4 ${props.refreshing ? "animate-spin" : ""}`}
                aria-hidden
              />
              Refresh
            </button>
          )}
          <Link href="/privacy" className="link -my-3 py-3">
            Privacy
          </Link>
          <button type="button" onClick={leave} className="link -my-3 py-3">
            {isDemo ? "Leave sample" : "Disconnect"}
          </button>
        </nav>
      </header>

      {isDemo && (
        <div className="rounded-lg bg-surface px-4 py-3 text-sm">
          <p className="text-muted">Sample data. Nothing here touches a real Hevy account.</p>
          <div role="group" aria-label="Sample accounts" className="mt-1 flex flex-wrap gap-x-5">
            {DEMO_ACCOUNTS.map((a) => (
              <button
                key={a.id}
                type="button"
                aria-pressed={a.id === props.demoId}
                onClick={() => props.onDemo(a.id)}
                className={`py-1.5 ${a.id === props.demoId ? "font-bold" : "link"}`}
              >
                {a.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {props.error && (
        <div role="alert" className="mt-3 flex items-start justify-between gap-4 text-warn">
          <p className="font-medium">{props.error}</p>
          <button type="button" className="link -my-3 py-3 text-sm" onClick={props.onDismissError}>
            Dismiss
          </button>
        </div>
      )}

      {!source ? (
        <main className="py-16">
          <h1 className="cast text-3xl">Nothing to plan yet</h1>
          <p className="mt-3 max-w-[34rem] leading-relaxed text-muted">
            Your Hevy account has no routines and no workouts. Log one workout in Hevy, then
            come back and tap Refresh.
          </p>
        </main>
      ) : (
        <div className="lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-16">
          <aside className="hidden pt-8 lg:block">
            <h2 className="pb-1 text-sm text-muted">
              {isNewRoutine ? "Recent workouts" : "Your routines"}
            </h2>
            {routineList(source.id)}
          </aside>

          {listOpen && (
            <main className="pt-6 pb-16 lg:hidden">
              <h1 className="cast pb-3 text-3xl leading-tight">
                What are you training today?
              </h1>
              {isNewRoutine && (
                <p className="pb-3 text-[15px] text-muted">
                  You have no saved routines, so these are your recent workouts.
                </p>
              )}
              {routineList(null)}
            </main>
          )}
          <main
            className={`max-w-xl pt-4 pb-36 lg:pt-8 ${listOpen ? "max-lg:hidden" : ""}`}
          >
            {sources.length > 1 && (
              <button
                type="button"
                onClick={openList}
                className="-ml-1 mb-3 inline-flex items-center gap-1.5 py-2 pr-2 text-[15px] font-medium lg:hidden"
              >
                <ArrowLeft className="size-4" aria-hidden />
                {isNewRoutine ? "All workouts" : "All routines"}
              </button>
            )}
            <h1 className="cast text-3xl leading-tight lg:text-4xl">{source.title}</h1>
            {isNewRoutine ? (
              <p className="mt-1 text-[15px] text-muted">
                You have no saved routines, so this repeats a recent workout.
              </p>
            ) : (
              suggestion?.why &&
              suggestion.id === source.id && (
                <p className="mt-1 text-[15px] text-muted">{suggestion.why}</p>
              )
            )}

            {ready ? (
              <>
                <BriefingView
                  briefing={buildBriefing({
                    source,
                    cards,
                    recentWorkouts: data.recentWorkouts,
                    nowMs,
                  })}
                  otherGyms={{
                    ignored: !countOtherGyms,
                    onChange: (ignored) => setCountOtherGyms(!ignored),
                  }}
                />
                {failedHere.length > 0 && (
                  <p className="mb-6 text-[15px]">
                    Hevy did not return history for {failedHere.length} of these.{" "}
                    <button
                      type="button"
                      className="link -my-2.5 py-2.5 font-medium"
                      onClick={() => requestHistory(failedHere.map((e) => e.templateId))}
                    >
                      Try again
                    </button>
                  </p>
                )}
                {cards.map((card) => (
                  <ExerciseCard
                    key={card.key}
                    card={card}
                    unit={unit}
                    distanceUnit={data.user.distance_unit}
                    adjust={{
                      onConfig: (c, config) => props.onConfig(source, c, config),
                      onWeight: props.onWeight,
                    }}
                  />
                ))}
              </>
            ) : historyError ? (
              <div role="alert" className="mt-8">
                <p className="font-medium text-warn">{historyError}</p>
                <button
                  type="button"
                  className="btn btn-line mt-4"
                  onClick={() => requestHistory(missing)}
                >
                  Try again
                </button>
              </div>
            ) : (
              <p role="status" className="mt-8 flex items-center gap-3 text-muted">
                <Loader2 className="size-5 animate-spin" aria-hidden />
                Looking up your past sets
              </p>
            )}
          </main>
        </div>
      )}

      {source && ready && cards.length > 0 && (
        <div
          className={`fixed inset-x-0 bottom-0 z-10 border-t border-line bg-bg pb-[env(safe-area-inset-bottom)] ${
            listOpen ? "max-lg:hidden" : ""
          }`}
        >
          <div className="mx-auto max-w-5xl px-5 py-3 lg:grid lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-x-16 lg:px-8">
            {canUndo && items.length > 0 && (
              <p className="mb-2 flex max-w-xl items-center justify-between gap-3 text-[15px] lg:col-start-2">
                You loaded this routine earlier.
                <button
                  type="button"
                  className="link -my-2 py-2 font-medium"
                  disabled={undoing}
                  onClick={undo}
                >
                  Undo
                </button>
              </p>
            )}
            <div className="flex max-w-xl items-center gap-3 lg:col-start-2">
              {items.length > 0 ? (
                <button
                  type="button"
                  className="btn btn-solid flex-1"
                  onClick={() => {
                    setFrozen(items);
                    setLoadSheet((s) => ({ open: true, run: s.run + 1 }));
                  }}
                >
                  {isNewRoutine ? "Save as Hevy routine" : "Load into Hevy"}
                </button>
              ) : (
                <p className="flex-1 leading-snug">
                  <strong>{canUndo ? "Loaded." : "Your routine already says this."}</strong> Start it in Hevy.
                </p>
              )}
              {canUndo && items.length === 0 && (
                <button
                  type="button"
                  className="btn btn-line"
                  disabled={undoing}
                  onClick={undo}
                >
                  Undo
                </button>
              )}
              <button type="button" className="btn btn-line" onClick={share}>
                Copy
                <span className="sr-only"> plan and recent workouts as text</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <div
        role="status"
        className="pointer-events-none fixed inset-x-0 bottom-24 z-20 flex justify-center px-5"
      >
        {toast && (
          <p className="max-w-md rounded-lg bg-ink px-4 py-3 text-[15px] text-bg">{toast}</p>
        )}
      </div>

      {source && (
        <LoadSheet
          key={loadSheet.run}
          open={loadSheet.open}
          onClose={() => setLoadSheet((s) => ({ ...s, open: false }))}
          title={source.title}
          items={items.length > 0 ? items : frozen}
          unchanged={cards.length - items.length}
          unit={unit}
          isDemo={isDemo}
          isNewRoutine={Boolean(isNewRoutine)}
          withNote={withNote}
          onWithNote={setWithNote}
          onLoad={(chosen) =>
            isNewRoutine
              ? props.onSaveAsRoutine(source, cards, withNote)
              : closeIfOutdated(props.onLoad(source, chosen))
          }
          onUndo={canUndo ? () => closeIfOutdated(props.onUndo(source)) : null}
          connectHref={props.connectHref}
        />
      )}
    </div>
  );
}
