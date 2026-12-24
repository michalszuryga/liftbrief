"use client";

import { Minus, Plus } from "lucide-react";
import { ReactNode, useId, useState } from "react";
import { topTargetWeight } from "@/lib/engine";
import { describeSets } from "@/lib/load";
import {
  BriefCard,
  DistanceUnit,
  ExerciseConfig,
  SetLine,
  WeightUnit,
} from "@/lib/types";
import {
  STEP_OPTIONS,
  formatDaysAgo,
  formatDistance,
  formatDuration,
  formatNumber,
  formatWeight,
  toUnit,
} from "@/lib/units";
import { Plates } from "./Plates";

export interface AdjustHandlers {
  onConfig: (card: BriefCard, config: ExerciseConfig | null) => void;
  onWeight: (card: BriefCard, weight: number | null) => void;
}

function Mark({ on, children }: { on: boolean; children: ReactNode }) {
  return on ? <mark className="mark">{children}</mark> : <>{children}</>;
}

function rest(seconds: number | null): string | null {
  return seconds && seconds > 0 ? `Rest ${formatDuration(seconds)}` : null;
}

function referenceLine(sets: SetLine[], distance: DistanceUnit, unit: WeightUnit) {
  return sets
    .map((s) =>
      [
        s.weightKg ? formatWeight(s.weightKg, unit) : null,
        s.distanceMeters ? formatDistance(s.distanceMeters, distance) : null,
        s.durationSeconds ? formatDuration(s.durationSeconds) : null,
      ]
        .filter(Boolean)
        .join(", ")
    )
    .filter(Boolean)
    .join(" / ");
}

export function ExerciseCard({
  card,
  unit,
  distanceUnit,
  adjust,
}: {
  card: BriefCard;
  unit: WeightUnit;
  distanceUnit: DistanceUnit;
  /** Leave out for a read-only card. */
  adjust?: AdjustHandlers;
}) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const panelId = useId();
  const { plan, last } = card;
  const goesUp = ["add_weight", "add_rep", "add_time"].includes(plan.action);
  const top = topTargetWeight(card);
  const canAdjust =
    adjust && last && (card.kind === "weight" || card.kind === "reps" || card.kind === "assisted");

  const meta = [
    card.supersetLabel ? `Superset ${card.supersetLabel}` : null,
    last
      ? `Last done ${formatDaysAgo(last.daysAgo)}${card.lastIsElsewhere ? ` in ${last.workoutTitle}` : ""}`
      : null,
    rest(card.restSeconds),
  ].filter(Boolean);

  return (
    <section aria-labelledby={titleId} className="border-t border-line py-6">
      <div className="flex items-baseline justify-between gap-4">
        <h3 id={titleId} className="cast text-lg leading-snug">
          {card.title}
        </h3>
        {plan.tag && (
          <p className={`shrink-0 text-[15px] font-bold ${goesUp ? "pr-[5px]" : ""}`}>
            <Mark on={goesUp}>{plan.tag}</Mark>
          </p>
        )}
      </div>
      {meta.length > 0 && <p className="mt-0.5 text-sm text-muted">{meta.join(" · ")}</p>}
      <p className={`mt-2 text-[15px] leading-snug ${card.signal && card.signal.kind !== "gym" ? "font-medium text-warn" : ""}`}>
        {plan.why}
      </p>

      {plan.sets.length > 0 && (
        <table className="mt-3 w-full border-collapse text-left">
          <thead>
            <tr className="text-[13px] text-muted">
              <th scope="col" className="w-11 pb-1.5 font-medium">Set</th>
              <th scope="col" className="pb-1.5 font-medium">Last time</th>
              <th scope="col" className="w-[46%] pb-1.5 font-medium">Today</th>
            </tr>
          </thead>
          <tbody>
            {plan.sets.map((target, i) => {
              const before = last?.sets[i];
              const moreReps =
                target.repsChanged && !target.weightChanged && Boolean(last);
              const amount = target.reps ?? null;
              return (
                <tr key={i} className="border-t border-line">
                  <td className="py-2 text-muted">{i + 1}</td>
                  <td className="py-2 text-muted">
                    {before
                      ? describeSets([before], unit).replace(/ reps$/, "")
                      : "–"}
                  </td>
                  <td className="py-2 text-lg leading-6 font-bold whitespace-nowrap">
                    {target.durationSeconds && !amount ? (
                      <Mark on={moreReps}>{formatDuration(target.durationSeconds)}</Mark>
                    ) : (
                      <>
                        {target.weightKg ? (
                          <>
                            <Mark on={target.weightChanged}>
                              {formatWeight(target.weightKg, unit)}
                            </Mark>
                            <span className="px-2.5 font-normal text-muted">×</span>
                          </>
                        ) : null}
                        <Mark on={moreReps}>{amount ?? "–"}</Mark>
                        {!target.weightKg && amount ? (
                          <span className="pl-2 text-[15px] font-normal text-muted">reps</span>
                        ) : null}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {card.kind === "reference" && last && (
        <p className="mt-2 font-bold">{referenceLine(last.sets, distanceUnit, unit)}</p>
      )}

      {card.skipped && (
        <p className="mt-3 text-sm text-muted">
          {card.skipped.workoutTitle} was more recent, but{" "}
          {describeSets(card.skipped.sets, unit)} is a different rep range, so it is not
          compared here.
        </p>
      )}

      {card.isBarbell && top !== null && last && (
        <div className="mt-4">
          <Plates weightKg={top} unit={unit} />
        </div>
      )}

      {card.setupNotes.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {card.setupNotes.slice(0, 3).map((note) => (
            <li key={note}>
              <span className="text-muted">Your note: </span>
              {note}
            </li>
          ))}
        </ul>
      )}

      {canAdjust && (
        <div className="mt-3">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen(!open)}
            className="link -my-2 py-2 text-sm font-medium"
          >
            {open ? "Done adjusting" : "Adjust"}
          </button>
          {open && (
            <AdjustPanel id={panelId} card={card} unit={unit} top={top} handlers={adjust} />
          )}
        </div>
      )}
    </section>
  );
}

function Stepper({
  label,
  value,
  display,
  step,
  min,
  onChange,
}: {
  label: string;
  value: number;
  display: string;
  step: number;
  min: number;
  onChange: (value: number) => void;
}) {
  const button =
    "flex size-11 items-center justify-center rounded-lg border-[1.5px] border-ink disabled:opacity-35";
  return (
    <div className="flex items-center justify-between gap-3 py-1.5" role="group" aria-label={label}>
      <span className="text-[15px]">{label}</span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={button}
          aria-label={`${label}: less`}
          disabled={value - step < min}
          onClick={() => onChange(Number((value - step).toFixed(2)))}
        >
          <Minus className="size-4" aria-hidden />
        </button>
        <output className="min-w-20 text-center text-lg font-bold">{display}</output>
        <button
          type="button"
          className={button}
          aria-label={`${label}: more`}
          onClick={() => onChange(Number((value + step).toFixed(2)))}
        >
          <Plus className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

function AdjustPanel({
  id,
  card,
  unit,
  top,
  handlers,
}: {
  id: string;
  card: BriefCard;
  unit: WeightUnit;
  top: number | null;
  handlers: AdjustHandlers;
}) {
  const selectId = useId();
  const range = card.range ?? { min: 8, max: 12 };
  const config = { range: card.range ?? undefined, step: card.step };
  const setRange = (min: number, max: number) =>
    handlers.onConfig(card, { ...config, range: { min, max } });
  const options = [...new Set([...STEP_OPTIONS[unit], card.step])].sort((a, b) => a - b);

  return (
    <div id={id} className="mt-2 rounded-lg bg-surface px-4 py-3">
      {top !== null && (
        <Stepper
          label={card.kind === "assisted" ? "Help today" : "Weight today"}
          value={toUnit(top, unit)}
          display={formatWeight(top, unit)}
          step={card.step}
          min={0}
          onChange={(v) => handlers.onWeight(card, v)}
        />
      )}
      <Stepper
        label="Fewest reps"
        value={range.min}
        display={String(range.min)}
        step={1}
        min={1}
        onChange={(v) => setRange(v, Math.max(v, range.max))}
      />
      <Stepper
        label="Most reps"
        value={range.max}
        display={String(range.max)}
        step={1}
        min={1}
        onChange={(v) => setRange(Math.min(v, range.min), v)}
      />
      {top !== null && (
        <div className="flex items-center justify-between gap-3 py-1.5">
          <label htmlFor={selectId} className="text-[15px]">
            Weight step
          </label>
          <select
            id={selectId}
            value={card.step}
            onChange={(e) =>
              handlers.onConfig(card, { ...config, step: Number(e.target.value) })
            }
            className="h-11 rounded-lg border-[1.5px] border-ink bg-surface px-3 font-bold"
          >
            {options.map((s) => (
              <option key={s} value={s}>
                {formatNumber(s)} {unit}
              </option>
            ))}
          </select>
        </div>
      )}
      <p className="mt-2 text-sm text-muted">
        When every set reaches the most reps, the weight goes up by one step. Rep and step
        settings are saved on this device.
      </p>
      {(card.hasCustomConfig || card.plan.action === "custom") && (
        <button
          type="button"
          className="link mt-1 py-2 text-sm font-medium"
          onClick={() => {
            handlers.onWeight(card, null);
            handlers.onConfig(card, null);
          }}
        >
          Back to the suggestion
        </button>
      )}
    </div>
  );
}
