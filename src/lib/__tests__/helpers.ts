import { buildCards, buildSources } from "../engine";
import {
  ExerciseConfigMap,
  HevyExerciseHistoryEntry,
  HevyExerciseTemplate,
  HevyRoutine,
  HevyRoutineSet,
  HevyWorkout,
  SetType,
  WeightUnit,
} from "../types";

export const NOW = Date.parse("2026-12-24T12:00:00Z");
export const ago = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

export type S = Partial<Omit<HevyRoutineSet, "index">> & { rpe?: number };

export function routineWith(sets: S[], extra: Partial<HevyRoutine["exercises"][number]> = {}): HevyRoutine {
  return {
    id: "r1",
    title: "Push Day",
    folder_id: 7,
    created_at: ago(90),
    updated_at: ago(9),
    exercises: [
      {
        index: 0,
        title: "Bench Press (Barbell)",
        exercise_template_id: "t1",
        rest_seconds: 120,
        superset_id: null,
        pinned_notes: [],
        sets: sets.map((s, index) => ({
          index,
          type: "normal" as SetType,
          weight_kg: null,
          reps: null,
          ...s,
        })),
        ...extra,
      },
    ],
  };
}

export function session(
  daysAgo: number,
  sets: S[],
  title = "Push Day",
  templateId = "t1"
): HevyExerciseHistoryEntry[] {
  return sets.map((s) => ({
    workout_id: `w-${title}-${daysAgo}`,
    workout_title: title,
    workout_start_time: ago(daysAgo),
    workout_end_time: ago(daysAgo),
    exercise_template_id: templateId,
    weight_kg: s.weight_kg ?? null,
    reps: s.reps ?? null,
    distance_meters: s.distance_meters ?? null,
    duration_seconds: s.duration_seconds ?? null,
    rpe: s.rpe ?? null,
    custom_metric: null,
    set_type: s.type ?? "normal",
  }));
}

/** One planned exercise plus its history in, one card out. */
export function plan(options: {
  planned: S[];
  history: HevyExerciseHistoryEntry[];
  unit?: WeightUnit;
  type?: string;
  title?: string;
  configs?: ExerciseConfigMap;
  customWeight?: number;
  workouts?: HevyWorkout[];
  failed?: boolean;
}) {
  const routine = routineWith(options.planned, options.title ? { title: options.title } : {});
  const source = buildSources([routine], [])[0];
  const templates: Record<string, HevyExerciseTemplate> = options.type
    ? { t1: { id: "t1", title: "x", type: options.type } }
    : {};
  const [card] = buildCards({
    source,
    historyByTemplate: { t1: options.history },
    templates,
    failedIds: options.failed ? ["t1"] : [],
    recentWorkouts: options.workouts ?? [],
    pinnedNotes: [],
    configs: options.configs ?? {},
    customWeights:
      options.customWeight === undefined
        ? {}
        : { [source.exercises[0].key]: options.customWeight },
    unit: options.unit ?? "kg",
    nowMs: NOW,
  });
  return { card, routine, source };
}

export const three = (s: S): S[] => [s, s, s];
export const kg = (card: ReturnType<typeof plan>["card"]) =>
  card.plan.sets.map((s) => s.weightKg);
export const reps = (card: ReturnType<typeof plan>["card"]) =>
  card.plan.sets.map((s) => s.reps);
