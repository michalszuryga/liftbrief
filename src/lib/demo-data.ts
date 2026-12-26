import {
  BootstrapPayload,
  HevyExerciseHistoryEntry,
  HevyExerciseTemplate,
  HevyPinnedNote,
  HevyRoutine,
  HevyWorkout,
  SetType,
  WeightUnit,
} from "./types";
import { lbsToKg } from "./units";

export interface DemoAccount {
  id: "routines" | "pounds" | "none";
  label: string;
  bootstrap: BootstrapPayload;
  historyByTemplate: Record<string, HevyExerciseHistoryEntry[]>;
  templates: Record<string, HevyExerciseTemplate>;
}

/** Fixed clock, so the sample accounts always tell the same story. */
export const DEMO_NOW_MS = Date.parse("2026-12-23T14:00:00.000Z");

// Same hour as the clock above, so "3 days ago" reads the same in every time zone.
const iso = (daysAgo: number, hour = 14) => {
  const d = new Date(DEMO_NOW_MS - daysAgo * 86_400_000);
  d.setUTCHours(hour, 0, 0, 0);
  return d.toISOString();
};

type Exercise = Pick<
  HevyExerciseTemplate,
  "id" | "title" | "type" | "equipment" | "primary_muscle_group"
>;
/** weight (in the account's unit), reps, optional RPE */
type SetSpec = [weight: number | null, reps: number | null, rpe?: number];

const EX = {
  bench: { id: "bench", title: "Bench Press (Barbell)", type: "weight_reps", equipment: "barbell", primary_muscle_group: "chest" },
  ohp: { id: "ohp", title: "Overhead Press (Barbell)", type: "weight_reps", equipment: "barbell", primary_muscle_group: "shoulders" },
  incline: { id: "incline", title: "Incline Bench Press (Dumbbell)", type: "weight_reps", equipment: "dumbbell", primary_muscle_group: "chest" },
  raise: { id: "raise", title: "Lateral Raise (Cable)", type: "weight_reps", equipment: "machine", primary_muscle_group: "shoulders" },
  pushdown: { id: "pushdown", title: "Triceps Rope Pushdown", type: "weight_reps", equipment: "machine", primary_muscle_group: "triceps" },
  pulldown: { id: "pulldown", title: "Lat Pulldown (Cable)", type: "weight_reps", equipment: "machine", primary_muscle_group: "lats" },
  row: { id: "row", title: "Chest Supported Row", type: "weight_reps", equipment: "machine", primary_muscle_group: "upper_back" },
  squat: { id: "squat", title: "Squat (Barbell)", type: "weight_reps", equipment: "barbell", primary_muscle_group: "quadriceps" },
  rdl: { id: "rdl", title: "Romanian Deadlift (Barbell)", type: "weight_reps", equipment: "barbell", primary_muscle_group: "hamstrings" },
  run: { id: "run", title: "Treadmill", type: "distance_duration", equipment: "machine", primary_muscle_group: "cardio" },
  pullup: { id: "pullup", title: "Pull Up", type: "reps_only", equipment: "none", primary_muscle_group: "lats" },
  dip: { id: "dip", title: "Triceps Dip (Assisted)", type: "bodyweight_assisted_reps", equipment: "machine", primary_muscle_group: "triceps" },
  dbraise: { id: "dbraise", title: "Lateral Raise (Dumbbell)", type: "weight_reps", equipment: "dumbbell", primary_muscle_group: "shoulders" },
  plank: { id: "plank", title: "Plank", type: "duration", equipment: "none", primary_muscle_group: "abdominals" },
  dbbench: { id: "dbbench", title: "Bench Press (Dumbbell)", type: "weight_reps", equipment: "dumbbell", primary_muscle_group: "chest" },
  curl: { id: "curl", title: "Hammer Curl (Dumbbell)", type: "weight_reps", equipment: "dumbbell", primary_muscle_group: "biceps" },
  cablerow: { id: "cablerow", title: "Seated Cable Row", type: "weight_reps", equipment: "machine", primary_muscle_group: "upper_back" },
  dbohp: { id: "dbohp", title: "Shoulder Press (Dumbbell)", type: "weight_reps", equipment: "dumbbell", primary_muscle_group: "shoulders" },
} satisfies Record<string, Exercise>;

const toKg = (w: number | null, unit: WeightUnit) =>
  w === null ? null : unit === "lbs" ? lbsToKg(w) : w;

function routine(
  unit: WeightUnit,
  id: string,
  title: string,
  exercises: Array<{
    ex: Exercise;
    rest: number;
    sets: SetSpec[];
    warmup?: SetSpec[];
    range?: [number, number];
    seconds?: number[];
    note?: string;
  }>
): HevyRoutine {
  return {
    id,
    title,
    folder_id: null,
    created_at: iso(60),
    updated_at: iso(9),
    exercises: exercises.map((e, index) => ({
      index,
      title: e.ex.title,
      exercise_template_id: e.ex.id,
      rest_seconds: e.rest,
      superset_id: null,
      pinned_notes: e.note
        ? [{ id: `${id}-${index}`, content: e.note, created_at: iso(40) }]
        : [],
      sets: [
        ...(e.warmup ?? []).map((s) => ({ s, type: "warmup" as SetType, sec: null })),
        ...e.sets.map((s, i) => ({ s, type: "normal" as SetType, sec: e.seconds?.[i] ?? null })),
      ].map(({ s, type, sec }, i) => ({
        index: i,
        type,
        weight_kg: toKg(s[0], unit),
        reps: s[1],
        duration_seconds: sec,
        rep_range:
          e.range && type === "normal" ? { start: e.range[0], end: e.range[1] } : null,
      })),
    })),
  };
}

function workout(
  unit: WeightUnit,
  id: string,
  title: string,
  routineId: string | null,
  daysAgo: number,
  exercises: Array<{
    ex: Exercise;
    sets: SetSpec[];
    warmup?: SetSpec[];
    drop?: SetSpec[];
    seconds?: number[];
    meters?: number;
    note?: string;
  }>
): HevyWorkout {
  return {
    id,
    title,
    routine_id: routineId,
    description: null,
    start_time: iso(daysAgo),
    end_time: iso(daysAgo, 15),
    exercises: exercises.map((e, index) => ({
      index,
      title: e.ex.title,
      exercise_template_id: e.ex.id,
      superset_id: null,
      pinned_notes: e.note
        ? [{ id: `${id}-${index}`, content: e.note, created_at: iso(daysAgo) }]
        : [],
      sets: [
        ...(e.warmup ?? []).map((s) => ({ s, type: "warmup" as SetType, sec: null })),
        ...e.sets.map((s, i) => ({ s, type: "normal" as SetType, sec: e.seconds?.[i] ?? null })),
        ...(e.drop ?? []).map((s) => ({ s, type: "dropset" as SetType, sec: null })),
      ].map(({ s, type, sec }, i) => ({
        index: i,
        type,
        weight_kg: toKg(s[0], unit),
        reps: s[1],
        rpe: s[2] ?? null,
        duration_seconds: sec,
        distance_meters: e.meters ?? null,
      })),
    })),
  };
}

function historyFrom(workouts: HevyWorkout[]) {
  const map: Record<string, HevyExerciseHistoryEntry[]> = {};
  for (const w of workouts) {
    for (const ex of w.exercises) {
      const list = (map[ex.exercise_template_id] ??= []);
      for (const s of ex.sets) {
        list.push({
          workout_id: w.id,
          workout_title: w.title,
          workout_start_time: w.start_time,
          workout_end_time: w.end_time,
          exercise_template_id: ex.exercise_template_id,
          weight_kg: s.weight_kg,
          reps: s.reps,
          distance_meters: s.distance_meters ?? null,
          duration_seconds: s.duration_seconds ?? null,
          rpe: s.rpe ?? null,
          custom_metric: null,
          set_type: s.type,
        });
      }
    }
  }
  return map;
}

function account(
  id: DemoAccount["id"],
  label: string,
  unit: WeightUnit,
  routines: HevyRoutine[],
  workouts: HevyWorkout[],
  pinnedNotes: HevyPinnedNote[] = []
): DemoAccount {
  return {
    id,
    label,
    bootstrap: {
      mode: "demo",
      user: {
        id: `demo-${id}`,
        username: "sample",
        name: "Sample account",
        url: "https://hevy.com",
        weight_unit: unit,
        distance_unit: unit === "lbs" ? "miles" : "kilometers",
        is_pro: false,
      },
      routines,
      routinesTruncated: false,
      recentWorkouts: workouts,
      pinnedNotes,
    },
    historyByTemplate: historyFrom(workouts),
    templates: Object.fromEntries(Object.values(EX).map((e) => [e.id, e])),
  };
}

const pin = (ex: Exercise, content: string): HevyPinnedNote => ({
  id: `pin-${ex.id}`,
  exercise_template_id: ex.id,
  content,
  created_at: iso(50),
});

// ---------------------------------------------------------------------------
// 1. Push / lower / upper split. Bench went up in Upper B, the press was heavy
//    there, and a shoulder note holds back the incline press and the lateral
//    raise, but not the two presses that felt fine since.
// ---------------------------------------------------------------------------
const kgRoutines = [
  routine("kg", "push-a", "Push Day A", [
    { ex: EX.bench, rest: 180, range: [6, 8], warmup: [[60, 8]], sets: [[90, 8], [90, 8], [90, 8]], note: "Warm-up: 5 min bike, band pull-aparts 2 × 15." },
    { ex: EX.ohp, rest: 150, range: [8, 10], sets: [[42.5, 9], [42.5, 9], [42.5, 9]] },
    { ex: EX.incline, rest: 120, sets: [[32.5, 10], [32.5, 10], [32.5, 10]] },
    { ex: EX.raise, rest: 75, range: [12, 15], sets: [[10, 12], [10, 12], [10, 12]] },
    { ex: EX.pushdown, rest: 60, sets: [[27.5, 12], [27.5, 12], [27.5, 12]] },
  ]),
  routine("kg", "lower-a", "Lower Day A", [
    { ex: EX.squat, rest: 180, warmup: [[70, 6]], sets: [[115, 5], [115, 5], [115, 5]] },
    { ex: EX.rdl, rest: 150, range: [8, 10], sets: [[105, 8], [105, 8], [105, 8]] },
    { ex: EX.run, rest: 0, sets: [[null, null]] },
  ]),
  routine("kg", "upper-b", "Upper B", [
    { ex: EX.bench, rest: 150, range: [6, 8], sets: [[90, 8], [90, 8], [90, 8]] },
    { ex: EX.ohp, rest: 180, sets: [[52.5, 5], [52.5, 5], [52.5, 5]] },
    { ex: EX.pulldown, rest: 120, range: [8, 12], sets: [[70, 10], [70, 9], [70, 9]] },
    { ex: EX.row, rest: 90, range: [8, 12], sets: [[55, 10], [55, 10], [55, 9]] },
  ]),
];

const kgWorkouts = [
  workout("kg", "w1", "Upper B", "upper-b", 3, [
    { ex: EX.bench, warmup: [[60, 8], [75, 5]], sets: [[92.5, 8, 8], [92.5, 8, 8.5], [92.5, 8, 9]] },
    { ex: EX.ohp, sets: [[52.5, 5, 8], [52.5, 5, 8.5], [52.5, 5, 9]] },
    { ex: EX.pulldown, sets: [[70, 11], [70, 10], [70, 10]] },
    { ex: EX.row, sets: [[57.5, 10], [57.5, 10], [57.5, 9]] },
  ]),
  workout("kg", "w2", "Lower Day A", "lower-a", 5, [
    { ex: EX.squat, warmup: [[70, 6]], sets: [[115, 5, 8], [115, 5, 8.5], [115, 5, 9]] },
    { ex: EX.rdl, sets: [[105, 10], [105, 10], [105, 9]] },
    { ex: EX.run, sets: [[null, null]], seconds: [1200], meters: 3200 },
  ]),
  workout("kg", "w3", "Push Day A", "push-a", 7, [
    { ex: EX.bench, warmup: [[60, 8]], sets: [[90, 8], [90, 8], [90, 7]] },
    { ex: EX.ohp, sets: [[42.5, 10], [42.5, 9], [42.5, 9]] },
    { ex: EX.incline, sets: [[32.5, 10], [32.5, 10], [32.5, 10]], note: "Right shoulder hurt a bit on the last set." },
    { ex: EX.raise, sets: [[10, 14], [10, 13], [10, 13]] },
    // The same exercise on a stack that feels much lighter, in another gym.
    { ex: EX.pushdown, sets: [[45, 12], [45, 12], [45, 11]] },
  ]),
  workout("kg", "w4", "Upper B", "upper-b", 10, [
    { ex: EX.bench, sets: [[90, 8], [90, 8], [90, 8]] },
    { ex: EX.ohp, sets: [[50, 5], [50, 5], [50, 5]] },
    { ex: EX.pulldown, sets: [[70, 10], [70, 10], [70, 9]] },
    { ex: EX.row, sets: [[55, 11], [55, 10], [55, 10]] },
  ]),
  workout("kg", "w5", "Lower Day A", "lower-a", 12, [
    { ex: EX.squat, sets: [[112.5, 5], [112.5, 5], [112.5, 5]] },
    { ex: EX.rdl, sets: [[105, 9], [105, 9], [105, 8]] },
    { ex: EX.run, sets: [[null, null]], seconds: [1200], meters: 3100 },
  ]),
  workout("kg", "w6", "Push Day A", "push-a", 14, [
    { ex: EX.bench, sets: [[87.5, 8], [87.5, 8], [87.5, 8]] },
    { ex: EX.ohp, sets: [[42.5, 9], [42.5, 9], [42.5, 8]] },
    { ex: EX.incline, sets: [[32.5, 10], [32.5, 9], [32.5, 9]] },
    { ex: EX.raise, sets: [[10, 13], [10, 13], [10, 12]] },
    { ex: EX.pushdown, sets: [[27.5, 12], [27.5, 12], [27.5, 11]] },
  ]),
  workout("kg", "w7", "Push Day A", "push-a", 21, [
    { ex: EX.bench, sets: [[85, 8], [85, 8], [85, 8]] },
    { ex: EX.ohp, sets: [[42.5, 8], [42.5, 8], [42.5, 8]] },
    { ex: EX.incline, sets: [[30, 10], [30, 10], [30, 10]] },
    { ex: EX.raise, sets: [[10, 12], [10, 12], [10, 12]] },
    { ex: EX.pushdown, sets: [[27.5, 11], [27.5, 11], [27.5, 10]] },
  ]),
];

// ---------------------------------------------------------------------------
// 2. Full body in pounds: a stalled lift, bodyweight, assisted and timed sets.
// ---------------------------------------------------------------------------
const lbRoutines = [
  routine("lbs", "full", "Full Body", [
    { ex: EX.squat, rest: 180, warmup: [[95, 6]], sets: [[185, 5], [185, 5], [185, 5]] },
    { ex: EX.rdl, rest: 150, range: [8, 10], sets: [[155, 8], [155, 8], [155, 8]] },
    { ex: EX.pullup, rest: 120, range: [6, 10], sets: [[null, 8], [null, 7], [null, 7]] },
    { ex: EX.dip, rest: 90, range: [8, 10], sets: [[40, 10], [40, 10], [40, 10]] },
    { ex: EX.dbraise, rest: 60, range: [10, 12], sets: [[25, 12], [25, 12], [25, 12]] },
    { ex: EX.plank, rest: 60, sets: [[null, null], [null, null]], seconds: [45, 45] },
  ]),
];

const fullBody = (id: string, daysAgo: number, squat: number, pullups: number[]) =>
  workout("lbs", id, "Full Body", "full", daysAgo, [
    { ex: EX.squat, warmup: [[95, 6]], sets: [[squat, 5, 8], [squat, 5, 8.5], [squat, 5, 8.5]] },
    { ex: EX.rdl, sets: [[155, 9], [155, 8], [155, 8]] },
    { ex: EX.pullup, sets: pullups.map((r): SetSpec => [null, r]) },
    { ex: EX.dip, sets: [[40, 10], [40, 10], [40, 10]] },
    { ex: EX.dbraise, sets: [[25, 12], [25, 12], [25, 12]], drop: [[15, 14]] },
    { ex: EX.plank, sets: [[null, null], [null, null]], seconds: [50, 45] },
  ]);

const lbWorkouts = [
  fullBody("m1", 2, 185, [9, 8, 7]),
  fullBody("m2", 5, 180, [8, 8, 7]),
  fullBody("m3", 9, 175, [8, 7, 7]),
];

// ---------------------------------------------------------------------------
// 3. No saved routines, and one lift that has not been done for weeks.
// ---------------------------------------------------------------------------
const adHocWorkouts = [
  workout("kg", "s1", "Chest and Arms", null, 2, [
    { ex: EX.dbbench, sets: [[30, 10], [30, 10], [30, 9]] },
    { ex: EX.curl, sets: [[16, 12], [16, 12], [16, 12]] },
    { ex: EX.pushdown, sets: [[25, 12], [25, 11], [25, 10]] },
  ]),
  workout("kg", "s2", "Back and Shoulders", null, 5, [
    { ex: EX.cablerow, sets: [[65, 10], [65, 10], [65, 8]] },
    { ex: EX.dbohp, sets: [[22, 8], [22, 8], [22, 7]] },
  ]),
  workout("kg", "s3", "Leg Day", null, 37, [
    { ex: EX.squat, sets: [[100, 8], [100, 8], [100, 8]] },
    { ex: EX.rdl, sets: [[90, 10], [90, 10], [90, 10]] },
  ]),
];

export const DEMO_ACCOUNTS: DemoAccount[] = [
  account("routines", "3 routines", "kg", kgRoutines, kgWorkouts, [
    pin(EX.bench, "Rack pin 3, pinky on the rings."),
  ]),
  account("pounds", "Full body, lbs", "lbs", lbRoutines, lbWorkouts, [
    pin(EX.squat, "Belt hole 4, high bar."),
  ]),
  account("none", "No routines", "kg", [], adHocWorkouts),
];

export function getDemoAccount(id: DemoAccount["id"]): DemoAccount {
  return DEMO_ACCOUNTS.find((a) => a.id === id) ?? DEMO_ACCOUNTS[0];
}
