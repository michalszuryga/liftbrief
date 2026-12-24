"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { describeSets } from "@/lib/load";
import { BriefCard, ExerciseEdit, WeightUnit } from "@/lib/types";
import { formatWeight } from "@/lib/units";
import { Sheet } from "./Sheet";

export interface LoadItem {
  card: BriefCard;
  edit: ExerciseEdit;
}

export type LoadResult =
  | { ok: true; verified: boolean }
  /** `outdated`: the routine changed in Hevy, so the plan on screen is being rebuilt. */
  | { ok: false; error: string; outdated?: boolean };

/** "90 kg → 95 kg", or the reps when only those change. */
function describeChange({ card, edit }: LoadItem, unit: WeightUnit): string {
  if (edit.sets.length === 0) {
    if (!edit.note) return "Numbers stay. The old [LiftBrief] note goes away.";
    // The routine holds a rep range, which stays. Today's reps travel in the note.
    const reps = card.plan.sets.map((s) => s.reps).filter(Boolean);
    return reps.length > 0
      ? `Weight stays. Today's reps go in the note: ${reps.join(", ")}`
      : "Numbers stay. Only the note is new.";
  }
  const before = card.plannedSets.filter((p) =>
    edit.sets.some((s) => s.setIndex === p.setIndex)
  );
  const weightOnly = edit.sets.every(
    (s) => s.reps === undefined && s.duration_seconds === undefined
  );
  const after = before.map((p) => {
    const s = edit.sets.find((e) => e.setIndex === p.setIndex)!;
    return {
      weightKg: s.weight_kg ?? p.weightKg,
      reps: s.reps ?? p.reps,
      durationSeconds: s.duration_seconds ?? p.durationSeconds,
    };
  });
  const text = (sets: typeof after) => {
    const weights = [...new Set(sets.map((s) => s.weightKg ?? 0))];
    if (weightOnly && weights.length === 1) {
      return weights[0] ? formatWeight(weights[0], unit) : "no weight";
    }
    return describeSets(sets, unit);
  };
  return `${text(before)} → ${text(after)}`;
}

export function LoadSheet({
  open,
  onClose,
  title,
  items,
  unchanged,
  unit,
  isDemo,
  isNewRoutine,
  withNote,
  onWithNote,
  onLoad,
  onUndo,
  connectHref,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  items: LoadItem[];
  /** Exercises where the routine already says what the plan says. */
  unchanged: number;
  unit: WeightUnit;
  isDemo: boolean;
  /** The source is a past workout, so this creates a routine. */
  isNewRoutine: boolean;
  withNote: boolean;
  onWithNote: (value: boolean) => void;
  onLoad: (items: LoadItem[]) => Promise<LoadResult>;
  onUndo: (() => Promise<LoadResult>) | null;
  connectHref: string | null;
}) {
  const [skipped, setSkipped] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ verified: boolean } | null>(null);

  const chosen = isNewRoutine ? items : items.filter((i) => !skipped.has(i.card.key));

  async function run(action: () => Promise<LoadResult>, onOk: (verified: boolean) => void) {
    setBusy(true);
    setError(null);
    const result = await action();
    setBusy(false);
    if (result.ok) onOk(result.verified);
    else setError(result.error);
  }

  const problem = error && (
    <p role="alert" className="mb-3 text-[15px] font-medium text-warn">
      {error}
    </p>
  );

  if (done) {
    return (
      <Sheet
        open={open}
        onClose={onClose}
        title={isDemo ? "That is all it takes" : `${title} is ready in Hevy`}
        footer={
          <>
            {problem}
            <div className="flex flex-wrap gap-3">
              {isDemo && connectHref ? (
                <a href={connectHref} className="btn btn-solid flex-1">
                  Connect with Hevy
                </a>
              ) : (
                <button type="button" className="btn btn-solid flex-1" onClick={onClose}>
                  Done
                </button>
              )}
              {onUndo && (
                <button
                  type="button"
                  className="btn btn-line"
                  disabled={busy}
                  onClick={() => run(onUndo, onClose)}
                >
                  Undo
                </button>
              )}
            </div>
          </>
        }
      >
        {!done.verified && (
          <p className="mb-4 font-medium text-warn">
            Hevy saved something slightly different from what we sent. Check the routine
            in Hevy before you train, or tap Undo.
          </p>
        )}
        {isDemo ? (
          <p className="leading-relaxed">
            This is sample data, so nothing was sent anywhere. With your own account,{" "}
            {title} would now open in Hevy with today&apos;s numbers already filled in.
          </p>
        ) : (
          <ol className="list-decimal space-y-2 pl-5 leading-relaxed">
            <li>Open Hevy on your phone.</li>
            <li>
              Start <strong>{title}</strong>.
            </li>
            <li>
              The weights are already in the sets
              {withNote ? ", and a [LiftBrief] note says what to aim for." : "."}
            </li>
          </ol>
        )}
      </Sheet>
    );
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={isNewRoutine ? `Save ${title} as a routine` : `Load into ${title}`}
      footer={
        <>
          {problem}
          <button
            type="button"
            className="btn btn-solid w-full"
            disabled={busy || chosen.length === 0}
            onClick={() => run(() => onLoad(chosen), (verified) => setDone({ verified }))}
          >
            {busy && <Loader2 className="size-5 animate-spin" aria-hidden />}
            {busy
              ? "Saving"
              : isNewRoutine
                ? "Save routine"
                : `Load ${chosen.length} ${chosen.length === 1 ? "exercise" : "exercises"}`}
          </button>
        </>
      }
    >
      <p className="text-[15px] leading-relaxed">
        {isNewRoutine
          ? "This adds a new routine to Hevy with today's numbers. You can edit or delete it there."
          : "On the left is what the routine says now, on the right what it will say. Warm-ups, drop sets, rest times, rep ranges and your own notes stay as they are."}
      </p>
      <ul className="mt-4">
        {items.map((item) => (
          <li key={item.card.key} className="border-t border-line">
            {isNewRoutine ? (
              <div className="py-3">
                <span className="block font-medium">{item.card.title}</span>
                <span className="block text-[15px] text-muted">
                  {describeSets(item.card.plan.sets, unit) || "No numbers"}
                </span>
              </div>
            ) : (
              <label className="flex cursor-pointer items-start gap-3 py-3">
                <input
                  type="checkbox"
                  className="mt-0.5 size-5 shrink-0 accent-[var(--ink)]"
                  checked={!skipped.has(item.card.key)}
                  onChange={(e) => {
                    const next = new Set(skipped);
                    if (e.target.checked) next.delete(item.card.key);
                    else next.add(item.card.key);
                    setSkipped(next);
                  }}
                />
                <span className="min-w-0">
                  <span className="block font-medium">{item.card.title}</span>
                  <span className="block text-[15px] text-muted">
                    {describeChange(item, unit)}
                  </span>
                </span>
              </label>
            )}
          </li>
        ))}
        {!isNewRoutine && unchanged > 0 && (
          <li className="border-t border-line py-3 text-[15px] text-muted">
            {unchanged === 1
              ? "1 other exercise stays as it is."
              : `${unchanged} other exercises stay as they are.`}
          </li>
        )}
      </ul>
      <label className="flex cursor-pointer items-start gap-3 border-t border-line py-3">
        <input
          type="checkbox"
          className="mt-0.5 size-5 shrink-0 accent-[var(--ink)]"
          checked={withNote}
          onChange={(e) => onWithNote(e.target.checked)}
        />
        <span className="text-[15px]">
          Add a short [LiftBrief] note with today&apos;s reps and the reason
        </span>
      </label>
    </Sheet>
  );
}
