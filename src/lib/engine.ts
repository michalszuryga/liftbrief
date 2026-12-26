import {
  cleanNotes,
  isWarmupNote,
  mentionsOtherGym,
  mentionsPain,
  painArea,
  quote,
} from "./notes";
import {
  BodyArea,
  BriefCard,
  ExerciseConfigMap,
  ExerciseKind,
  ExercisePlan,
  HevyExerciseHistoryEntry,
  HevyExerciseNote,
  HevyExerciseTemplate,
  HevyPinnedNote,
  HevyRoutine,
  HevyWorkout,
  NoteSignal,
  PastSession,
  PlanReason,
  PlannedSet,
  RepRange,
  SessionSource,
  SetLine,
  SetTarget,
  SourceExercise,
  WeightUnit,
} from "./types";
import {
  calendarDaysBetween,
  defaultStep,
  floorTo,
  formatDaysAgo,
  formatNumber,
  formatWeight,
  fromUnit,
  sameWeight,
  toUnit,
} from "./units";

/** Muscles that load a sore body part. Hevy names one main muscle per exercise. */
const AREA_MUSCLES: Record<BodyArea, string[]> = {
  knee: ["quadriceps", "hamstrings", "glutes", "calves"],
  shoulder: ["shoulders", "chest"],
  elbow: ["biceps", "triceps", "forearms"],
  wrist: ["forearms", "biceps", "triceps"],
  "lower back": ["lower_back", "hamstrings", "glutes", "quadriceps"],
  "upper back": ["upper_back", "lats", "traps"],
  neck: ["neck", "traps", "shoulders"],
  hip: ["glutes", "quadriceps", "hamstrings", "adductors", "abductors"],
  chest: ["chest", "shoulders"],
  ankle: ["calves", "quadriceps"],
};

/** After this many days away, start lighter instead of adding weight. */
export const LONG_BREAK_DAYS = 28;
/** Share of the old weight to start with again. The longer away, the lighter. */
const comebackShare = (daysAgo: number) => (daysAgo >= 180 ? 0.7 : daysAgo >= 84 ? 0.8 : 0.9);
/** Average RPE on the top sets from which we repeat the weight once more. */
export const NEAR_LIMIT_RPE = 9.5;
/** Same top weight and no extra reps for this many sessions = stuck. */
export const STUCK_SESSIONS = 3;
/** A pain note older than this no longer holds the weight back. */
const PAIN_NOTE_DAYS = 21;
/** Timed sets this long are cardio, not holds. */
const CARDIO_SECONDS = 600;

const isWarmupOrDrop = (type: string) => type === "warmup" || type === "dropset";

// ---------------------------------------------------------------------------
// Sources: what the lifter is about to do
// ---------------------------------------------------------------------------

function noteTexts(ex: {
  notes?: string | null;
  pinned_notes?: HevyExerciseNote[];
}): string[] {
  if (ex.pinned_notes) return ex.pinned_notes.map((n) => n.content);
  return ex.notes ? [ex.notes] : [];
}

function toRange(
  range: { start: number | null; end: number | null } | null | undefined
): RepRange | null {
  const start = range?.start ?? null;
  const end = range?.end ?? null;
  if (start && end) return { min: Math.min(start, end), max: Math.max(start, end) };
  if (start) return { min: start, max: start + 2 };
  if (end) return { min: Math.max(1, end - 2), max: end };
  return null;
}

export function routineToSource(routine: HevyRoutine): SessionSource {
  const exercises = [...routine.exercises].sort((a, b) => a.index - b.index);
  return {
    id: routine.id,
    kind: "routine",
    title: routine.title?.trim() || "Untitled routine",
    updatedAt: routine.updated_at,
    exercises: exercises.map((ex, position) => ({
      key: `${routine.id}:${position}:${ex.exercise_template_id}`,
      position,
      title: ex.title,
      templateId: ex.exercise_template_id,
      restSeconds: ex.rest_seconds,
      supersetId: ex.superset_id ?? null,
      plannedSets: ex.sets
        .map((s, setIndex): PlannedSet & { type: string } => ({
          setIndex,
          type: s.type,
          weightKg: s.weight_kg ?? null,
          reps: s.reps ?? null,
          durationSeconds: s.duration_seconds ?? null,
          range: toRange(s.rep_range),
        }))
        .filter((s) => !isWarmupOrDrop(s.type))
        .map(({ setIndex, weightKg, reps, durationSeconds, range }) => ({
          setIndex,
          weightKg,
          reps,
          durationSeconds,
          range,
        })),
      notes: cleanNotes(noteTexts(ex)),
    })),
  };
}

export function workoutToSource(workout: HevyWorkout): SessionSource {
  const exercises = [...workout.exercises].sort((a, b) => a.index - b.index);
  return {
    id: `workout:${workout.id}`,
    kind: "workout",
    title: workout.title?.trim() || "Recent workout",
    updatedAt: workout.start_time,
    exercises: exercises.map((ex, position) => ({
      key: `workout:${workout.id}:${position}:${ex.exercise_template_id}`,
      position,
      title: ex.title,
      templateId: ex.exercise_template_id,
      restSeconds: null,
      supersetId: ex.superset_id ?? null,
      // No plan was ever written down, so only the number of sets carries over.
      plannedSets: ex.sets
        .filter((s) => !isWarmupOrDrop(s.type))
        .map((_, setIndex) => ({
          setIndex,
          weightKg: null,
          reps: null,
          durationSeconds: null,
          range: null,
        })),
      notes: [],
    })),
  };
}

/** Saved routines, or one entry per distinct recent workout when there are none. */
export function buildSources(
  routines: HevyRoutine[],
  recentWorkouts: HevyWorkout[]
): SessionSource[] {
  const usable = routines.filter((r) => r.exercises.length > 0);
  if (usable.length > 0) return usable.map(routineToSource);

  const seen = new Set<string>();
  const sources: SessionSource[] = [];
  for (const w of newestFirst(recentWorkouts)) {
    const key = (w.title || w.id).trim().toLowerCase();
    if (seen.has(key) || w.exercises.length === 0) continue;
    seen.add(key);
    sources.push(workoutToSource(w));
    if (sources.length >= 8) break;
  }
  return sources;
}

export function newestFirst(workouts: HevyWorkout[]): HevyWorkout[] {
  return [...workouts].sort(
    (a, b) => Date.parse(b.start_time) - Date.parse(a.start_time)
  );
}

export const matchesSource = (w: HevyWorkout, s: SessionSource) =>
  s.kind === "routine" && w.routine_id
    ? w.routine_id === s.id
    : w.title.trim().toLowerCase() === s.title.toLowerCase();

/**
 * Guess which session is up next from the order the lifter actually trains in:
 * whatever followed the latest session last time around, otherwise the one that
 * has waited longest among those trained recently.
 */
export function suggestNext(
  sources: SessionSource[],
  recentWorkouts: HevyWorkout[]
): { id: string; why: string | null } | null {
  if (sources.length === 0) return null;
  const order = newestFirst(recentWorkouts)
    .map((w) => sources.find((s) => matchesSource(w, s)))
    .filter((s): s is SessionSource => Boolean(s));
  if (order.length === 0) return { id: sources[0].id, why: null };

  const latest = order[0];
  const previous = order.findIndex((s, i) => i > 0 && s.id === latest.id);
  if (previous > 0) {
    const follower = order[previous - 1];
    if (follower.id !== latest.id) {
      return {
        id: follower.id,
        why: `Up next: last time you did this after ${latest.title}.`,
      };
    }
  }
  const distinct = [...new Map(order.map((s) => [s.id, s])).values()];
  if (distinct.length === 1) return { id: latest.id, why: null };
  return {
    id: distinct[distinct.length - 1].id,
    why: "Up next: it has been the longest since you did this one.",
  };
}

export function lastDoneDaysAgo(
  source: SessionSource,
  recentWorkouts: HevyWorkout[],
  nowMs: number
): number | null {
  const w = newestFirst(recentWorkouts).find((x) => matchesSource(x, source));
  return w ? calendarDaysBetween(Date.parse(w.start_time), nowMs) : null;
}

// ---------------------------------------------------------------------------
// History: what the lifter did before
// ---------------------------------------------------------------------------

/** Past sessions with at least one real working set, newest first. */
export function pastSessions(
  templateId: string,
  entries: HevyExerciseHistoryEntry[],
  nowMs: number
): PastSession[] {
  const byWorkout = new Map<string, PastSession>();
  for (const e of entries) {
    if (e.exercise_template_id !== templateId) continue;
    let session = byWorkout.get(e.workout_id);
    if (!session) {
      session = {
        workoutId: e.workout_id,
        workoutTitle: e.workout_title?.trim() || "Workout",
        startTime: e.workout_start_time,
        daysAgo: calendarDaysBetween(Date.parse(e.workout_start_time), nowMs),
        sets: [],
      };
      byWorkout.set(e.workout_id, session);
    }
    if (isWarmupOrDrop(e.set_type)) continue;
    const isEmpty =
      !e.reps && !e.duration_seconds && !e.distance_meters && !e.custom_metric;
    if (isEmpty) continue;
    session.sets.push({
      weightKg: e.weight_kg,
      reps: e.reps,
      durationSeconds: e.duration_seconds,
      distanceMeters: e.distance_meters,
      rpe: e.rpe,
    });
  }
  return [...byWorkout.values()]
    .filter((s) => s.sets.length > 0)
    .sort((a, b) => Date.parse(b.startTime) - Date.parse(a.startTime));
}

function kindOf(
  template: HevyExerciseTemplate | undefined,
  title: string,
  sets: SetLine[]
): ExerciseKind {
  switch (template?.type) {
    case "bodyweight_assisted_reps":
      return "assisted";
    case "distance_duration":
    case "short_distance_weight":
    case "floors_duration":
    case "steps_duration":
      return "reference";
  }
  if (!template && /assisted/i.test(title)) return "assisted";
  if (sets.some((s) => (s.distanceMeters ?? 0) > 0)) return "reference";

  const timed =
    template?.type === "duration" ||
    template?.type === "weight_duration" ||
    (sets.length > 0 && sets.every((s) => !s.reps && (s.durationSeconds ?? 0) > 0));
  if (timed) {
    return sets.some((s) => (s.durationSeconds ?? 0) >= CARDIO_SECONDS)
      ? "reference"
      : "duration";
  }
  if (sets.length > 0 && sets.every((s) => !s.reps)) return "reference";
  if (sets.length > 0) {
    return sets.some((s) => (s.weightKg ?? 0) > 0) ? "weight" : "reps";
  }
  return template?.type === "reps_only" ? "reps" : "weight";
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Indexes of the heaviest sets (for assisted lifts: the least help). */
function topSetIndexes(sets: SetLine[], kind: ExerciseKind, unit: WeightUnit) {
  if (kind !== "weight" && kind !== "assisted") return sets.map((_, i) => i);
  const weights = sets.map((s) => s.weightKg ?? 0);
  const top = kind === "assisted" ? Math.min(...weights) : Math.max(...weights);
  return sets
    .map((_, i) => i)
    .filter((i) => sameWeight(weights[i], top, unit));
}

function topReps(session: PastSession, kind: ExerciseKind, unit: WeightUnit) {
  return topSetIndexes(session.sets, kind, unit).map(
    (i) => session.sets[i].reps ?? 0
  );
}

function topWeight(session: PastSession, kind: ExerciseKind, unit: WeightUnit) {
  return session.sets[topSetIndexes(session.sets, kind, unit)[0]].weightKg ?? 0;
}

// ---------------------------------------------------------------------------
// Rep ranges: read the plan the lifter already made, never impose 8-12
// ---------------------------------------------------------------------------

function rangeFromReps(reps: number): RepRange {
  if (reps <= 5) return { min: 3, max: 5 };
  if (reps <= 8) return { min: 5, max: 8 };
  if (reps <= 12) return { min: 8, max: 12 };
  if (reps <= 15) return { min: 10, max: 15 };
  return { min: 15, max: Math.max(20, reps) };
}

/** One rep range per planned set. */
export function resolveRanges(
  planned: PlannedSet[],
  custom: RepRange | undefined,
  latest: PastSession | null,
  kind: ExerciseKind,
  unit: WeightUnit
): RepRange[] {
  if (custom) return planned.map(() => custom);

  const reps = planned.map((s) => s.reps ?? 0).filter((r) => r > 0);
  const weights = planned.map((s) => s.weightKg);
  const straightSets = weights.every((w) => sameWeight(w, weights[0], unit));

  let fallback: RepRange;
  if (reps.length > 0) {
    // 5/5/5 means "5 reps". 12/11/9 at one weight means "somewhere in 9-12".
    fallback = { min: Math.min(...reps), max: Math.max(...reps) };
  } else if (latest) {
    fallback = rangeFromReps(Math.max(...topReps(latest, kind, unit)));
  } else {
    fallback = { min: 8, max: 12 };
  }

  return planned.map((s) => {
    if (s.range) return s.range;
    // A pyramid (weight changes from set to set) has its own rep goal per set.
    if (!straightSets && s.reps) return { min: s.reps, max: s.reps };
    return fallback;
  });
}

/**
 * Heavy fives on Monday say little about sets of twelve on Thursday. Use the
 * latest session that trained the same rep range, wherever it was logged.
 *
 * Another rep range means a trade: heavier for fewer reps, or lighter for more.
 * Lighter AND fewer is a bad day or a sore knee, and that is where to start from.
 */
function pickReference(
  sessions: PastSession[],
  range: RepRange,
  sourceTitle: string,
  kind: ExerciseKind,
  unit: WeightUnit
): { ref: PastSession; skipped: PastSession | null; convert: boolean } {
  const latest = sessions[0];
  if (kind !== "weight") return { ref: latest, skipped: null, convert: false };

  const title = sourceTitle.toLowerCase();
  const fits = (s: PastSession) => {
    const reps = avg(topReps(s, kind, unit));
    // Same workout: short of the goal is normal, half of it means a new goal.
    if (s.workoutTitle.toLowerCase() === title) return reps * 2 > range.min;
    return reps >= range.min - 2 && reps <= range.max + 3;
  };
  if (fits(latest)) return { ref: latest, skipped: null, convert: false };
  const match = sessions.find((s) => s.daysAgo <= 60 && fits(s));
  if (match) {
    const heavier = topWeight(latest, kind, unit) - topWeight(match, kind, unit);
    const moreReps = avg(topReps(latest, kind, unit)) - avg(topReps(match, kind, unit));
    return heavier * moreReps < 0
      ? { ref: match, skipped: latest, convert: false }
      : { ref: latest, skipped: null, convert: false };
  }
  return { ref: latest, skipped: null, convert: true };
}

// ---------------------------------------------------------------------------
// The plan
// ---------------------------------------------------------------------------

interface PlanInput {
  kind: ExerciseKind;
  planned: PlannedSet[];
  ranges: RepRange[];
  sessions: PastSession[];
  ref: PastSession;
  convert: boolean;
  step: number;
  unit: WeightUnit;
  /** Set when the lifter's own words say: do not go up today. */
  hold: string | null;
}

/** Stretch or cut last time's sets to the number of sets planned today. */
function alignSets(sets: SetLine[], count: number): SetLine[] {
  return Array.from(
    { length: count },
    (_, i) => sets[i] ?? sets[sets.length - 1]
  );
}

function asTargets(
  rows: SetLine[],
  next: Array<Partial<Pick<SetTarget, "weightKg" | "reps" | "durationSeconds">>>,
  unit: WeightUnit
): SetTarget[] {
  return rows.map((row, i) => {
    const weightKg = next[i].weightKg !== undefined ? next[i].weightKg! : row.weightKg;
    const reps = next[i].reps !== undefined ? next[i].reps! : row.reps;
    const durationSeconds =
      next[i].durationSeconds !== undefined
        ? next[i].durationSeconds!
        : row.durationSeconds;
    return {
      weightKg,
      reps,
      durationSeconds,
      weightChanged: !sameWeight(weightKg, row.weightKg, unit),
      repsChanged:
        reps !== row.reps || durationSeconds !== row.durationSeconds,
    };
  });
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const everySet = (n: number) => (n === 1 ? "your top set" : "every set");

function isStuck(
  sessions: PastSession[],
  kind: ExerciseKind,
  unit: WeightUnit
): boolean {
  const recent = sessions.slice(0, STUCK_SESSIONS);
  if (recent.length < STUCK_SESSIONS) return false;
  if (recent[recent.length - 1].daysAgo > 60) return false;
  const weight = topWeight(recent[0], kind, unit);
  if (!recent.every((s) => sameWeight(topWeight(s, kind, unit), weight, unit))) {
    return false;
  }
  const score = recent.map((s) => avg(topReps(s, kind, unit)));
  return score.slice(1).every((older) => score[0] <= older);
}

function lighterPlan(
  input: PlanInput,
  /** After a break nobody should be asked for more reps than last time. */
  capReps: boolean,
  share: number,
  reason: PlanReason,
  why: (from: string, to: string) => string
): ExercisePlan {
  const { ref, planned, ranges, unit, step, kind } = input;
  const rows = alignSets(ref.sets, planned.length);
  const lower = (kg: number) => {
    const from = toUnit(kg, unit);
    const to = floorTo(from * share, step);
    return fromUnit(to > 0 && to < from ? to : from, unit);
  };
  const top = topWeight(ref, kind, unit);
  return {
    action: "lighter",
    tag: `About ${Math.round((1 - share) * 100)}% lighter`,
    reason,
    why: why(formatWeight(top, unit), formatWeight(lower(top), unit)),
    sets: asTargets(
      rows,
      rows.map((r, i) => ({
        weightKg: r.weightKg ? lower(r.weightKg) : r.weightKg,
        reps: capReps && r.reps ? Math.min(r.reps, ranges[i].max) : ranges[i].max,
      })),
      unit
    ),
  };
}

/** Exactly one more rep than last time, on the weakest top set. */
function oneMoreRep(rows: SetLine[], top: number[], ranges: RepRange[] | null) {
  const open = ranges ? top.filter((i) => (rows[i].reps ?? 0) < ranges[i].max) : top;
  const pool = open.length > 0 ? open : top;
  const pick = pool.reduce((best, i) =>
    (rows[i].reps ?? 0) < (rows[best].reps ?? 0) ? i : best
  );
  return {
    pick,
    from: rows[pick].reps ?? 0,
    next: rows.map((r, i) => (i === pick ? { reps: (r.reps ?? 0) + 1 } : {})),
  };
}

function planReps(input: PlanInput): ExercisePlan {
  const { ref, planned, ranges, sessions, step, unit, kind, hold, convert } = input;
  const latest = sessions[0];
  const rows = alignSets(ref.sets, planned.length);
  const top = topSetIndexes(rows, kind, unit);
  const reps = top.map((i) => rows[i].reps ?? 0);
  const same = (why: string, reason: PlanReason | null = null): ExercisePlan => ({
    action: "repeat",
    tag: "Same as last time",
    why,
    reason,
    sets: asTargets(rows, rows.map(() => ({})), unit),
  });

  const longBreak = latest.daysAgo >= LONG_BREAK_DAYS;
  if (hold && !longBreak) {
    if (ref.sets.length >= planned.length) return same(hold);
    // Cut short last time: "same as last time" would hide the extra sets.
    return {
      ...same(
        `${hold} You did ${ref.sets.length} of ${plural(planned.length, "set")} last time, so see how the first one feels.`
      ),
      tag: "No increase",
    };
  }

  if (longBreak && !(kind === "weight" && convert && !hold)) {
    const gap = `You last did this ${formatDaysAgo(latest.daysAgo)}.`;
    if (kind === "weight") {
      return lighterPlan(
        input,
        true,
        comebackShare(latest.daysAgo),
        "long_break",
        (from, to) => `${gap} Start with ${to} instead of ${from}, then build back up.`
      );
    }
    return same(`${gap} Match your old numbers before going for more.`, "long_break");
  }

  if (kind === "weight" && convert) {
    // Epley estimate with two reps in reserve, rounded down to a loadable weight.
    const bestIndex = top[0];
    const best = toUnit(rows[bestIndex].weightKg ?? 0, unit);
    const bestReps = Math.min(rows[bestIndex].reps ?? 1, 15);
    const goal = ranges[0].max;
    const estimate = (best * (1 + bestReps / 30)) / (1 + (goal + 2) / 30);
    const target = Math.max(step, floorTo(longBreak ? estimate * comebackShare(latest.daysAgo) : estimate, step));
    return {
      action: "start",
      tag: "New rep range",
      reason: longBreak ? "long_break" : "new_range",
      why: `You last did ${formatWeight(rows[bestIndex].weightKg ?? 0, unit)} × ${
        rows[bestIndex].reps ?? 0
      }${longBreak ? `, ${formatDaysAgo(latest.daysAgo)}` : ""}. For ${goal} reps, about ${formatNumber(target)} ${unit} is a safe start.`,
      sets: asTargets(
        rows,
        rows.map((_, i) => ({ weightKg: fromUnit(target, unit), reps: ranges[i].max })),
        unit
      ),
    };
  }

  // Skipped most of the workout: finish it before judging it.
  if (ref.sets.length * 3 < planned.length * 2) {
    return same(
      `You did ${ref.sets.length} of ${plural(planned.length, "set")} last time. Finish all ${planned.length} before going up.`,
      "unfinished"
    );
  }

  const cleared = top.every((i) => (rows[i].reps ?? 0) >= ranges[i].max);
  const rpes = top.map((i) => rows[i].rpe ?? 0).filter((r) => r > 0);

  if (kind === "reps") {
    const { pick, from, next } = oneMoreRep(rows, top, cleared ? null : ranges);
    return {
      action: "add_rep",
      tag: "+1 rep",
      reason: null,
      why: cleared
        ? `You reached ${Math.min(...reps)} on ${everySet(top.length)}. Keep adding reps, or add weight if it feels easy.`
        : `One more rep than last time: set ${pick + 1} goes from ${from} to ${from + 1}.`,
      sets: asTargets(rows, next, unit),
    };
  }

  // Once is enough: the same weight done in full twice in a row has been earned.
  const before = sessions[sessions.indexOf(ref) + 1];
  const repeated =
    before !== undefined &&
    sameWeight(topWeight(before, kind, unit), topWeight(ref, kind, unit), unit) &&
    topReps(before, kind, unit).length >= top.length &&
    topReps(before, kind, unit).every((r) => r >= Math.max(...top.map((i) => ranges[i].max)));
  if (cleared && !repeated && rpes.length > 0 && avg(rpes) >= NEAR_LIMIT_RPE) {
    return same(
      `You got every rep, but at RPE ${formatNumber(Number(avg(rpes).toFixed(1)))}. Repeat it once more, then go up.`,
      "near_limit"
    );
  }

  if (cleared) {
    const goal = Math.max(...top.map((i) => ranges[i].max));
    const floor = Math.min(...top.map((i) => ranges[i].min));
    const over = top.some((i) => (rows[i].reps ?? 0) > ranges[i].max);
    const did = `You did ${goal} reps${over ? " or more" : ""} on ${everySet(top.length)}`;
    const stepText = `${formatNumber(step)} ${unit}`;
    const bump = (kg: number) =>
      fromUnit(
        kind === "assisted"
          ? Math.max(0, toUnit(kg, unit) - step)
          : toUnit(kg, unit) + step,
        unit
      );
    return {
      action: "add_weight",
      tag: kind === "assisted" ? `${stepText} less help` : `+${stepText}`,
      reason: null,
      why:
        kind === "assisted"
          ? `${did}, so take ${stepText} off the assistance.`
          : floor < goal
            ? `${did}, so add ${stepText}. It is fine to drop to ${floor} reps.`
            : `${did}, so add ${stepText}.`,
      sets: asTargets(
        rows,
        rows.map((r, i) =>
          top.includes(i)
            ? { weightKg: bump(r.weightKg ?? 0), reps: ranges[i].min }
            : {}
        ),
        unit
      ),
    };
  }

  // `ref` can be older than the latest session; only judge comparable ones.
  const comparable = sessions.slice(sessions.indexOf(ref));
  if (kind === "weight" && isStuck(comparable, kind, unit)) {
    return lighterPlan(
      input,
      false,
      0.9,
      "stuck",
      (from, to) =>
        `${from} has not moved for ${STUCK_SESSIONS} workouts. Drop to ${to} and build back up.`
    );
  }

  const { pick, from, next } = oneMoreRep(rows, top, ranges);
  const goal = ranges[pick].max;
  return {
    action: "add_rep",
    tag: "+1 rep",
    reason: null,
    why: `One more rep than last time: set ${pick + 1} goes from ${from} to ${
      from + 1
    }. At ${goal} on ${everySet(top.length)}, the weight goes up.`,
    sets: asTargets(rows, next, unit),
  };
}

function planDuration(input: PlanInput): ExercisePlan {
  const { ref, planned, sessions, hold, unit } = input;
  const rows = alignSets(ref.sets, planned.length);
  if (hold || sessions[0].daysAgo >= LONG_BREAK_DAYS) {
    return {
      action: "repeat",
      tag: "Same as last time",
      reason: hold ? null : "long_break",
      why:
        hold ??
        `You last did this ${formatDaysAgo(sessions[0].daysAgo)}. Match your old time first.`,
      sets: asTargets(rows, rows.map(() => ({})), unit),
    };
  }
  const add = Math.min(...rows.map((r) => r.durationSeconds ?? 0)) >= 60 ? 10 : 5;
  return {
    action: "add_time",
    tag: `+${add} s`,
    reason: null,
    why: `Hold each set ${add} seconds longer than last time.`,
    sets: asTargets(
      rows,
      rows.map((r) => ({ durationSeconds: (r.durationSeconds ?? 0) + add })),
      unit
    ),
  };
}

function planFirstTime(
  planned: PlannedSet[],
  ranges: RepRange[],
  kind: ExerciseKind
): ExercisePlan {
  const hasPlan = planned.some((s) => (s.weightKg ?? 0) > 0);
  return {
    action: "start",
    tag: "First time",
    reason: "first_time",
    why:
      kind === "duration"
        ? "No past sets yet. Hold it as long as your form stays clean."
        : hasPlan
          ? "No past sets yet, so these are the numbers from your routine."
          : "No past sets yet. Pick a weight you could lift two more times than asked.",
    sets: planned.map((s, i) => ({
      weightKg: s.weightKg,
      reps: kind === "duration" ? null : s.reps ?? ranges[i].min,
      durationSeconds: s.durationSeconds,
      weightChanged: false,
      repsChanged: false,
    })),
  };
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

export interface BuildCardsParams {
  source: SessionSource;
  historyByTemplate: Record<string, HevyExerciseHistoryEntry[]>;
  templates: Record<string, HevyExerciseTemplate>;
  failedIds?: string[];
  recentWorkouts: HevyWorkout[];
  pinnedNotes: HevyPinnedNote[];
  configs: ExerciseConfigMap;
  /** Plan from workouts at other gyms too, instead of leaving them out. */
  countOtherGyms?: boolean;
  /** Weight the lifter dialled in for today, by card key, in their own unit. */
  customWeights?: Record<string, number>;
  unit: WeightUnit;
  nowMs: number;
}

export const configKey = (source: SessionSource, templateId: string) =>
  `${source.kind === "routine" ? source.id : source.title.toLowerCase()}:${templateId}`;

function supersetLabels(exercises: SourceExercise[]): Map<number, string> {
  const labels = new Map<number, string>();
  for (const ex of exercises) {
    if (ex.supersetId === null || labels.has(ex.supersetId)) continue;
    labels.set(ex.supersetId, String.fromCharCode(65 + (labels.size % 26)));
  }
  return labels;
}

/** Notes the lifter wrote on this exercise in one specific workout. */
function notesFromWorkout(
  workout: HevyWorkout | undefined,
  templateId: string
): string[] {
  if (!workout) return [];
  return cleanNotes(
    workout.exercises
      .filter((e) => e.exercise_template_id === templateId)
      .flatMap(noteTexts)
  );
}

interface PainReport {
  note: string;
  exerciseTitle: string | null;
  templateId: string | null;
  area: BodyArea;
  startMs: number;
  daysAgo: number;
}

/**
 * Pain the lifter wrote down lately, with a body part we recognise. Only the last
 * workout with that exercise counts: done again without a note means it settled.
 */
function painReports(
  workouts: HevyWorkout[],
  isPinned: (note: string) => boolean,
  /** Hevy translates names in workouts but not in routines. Use one of them. */
  titles: Map<string, string>,
  nowMs: number
): PainReport[] {
  const seen = new Set<string>();
  const reports: PainReport[] = [];
  for (const w of newestFirst(workouts)) {
    const startMs = Date.parse(w.start_time);
    const daysAgo = calendarDaysBetween(startMs, nowMs);
    if (daysAgo > PAIN_NOTE_DAYS) break;
    const add = (note: string, title: string | null, templateId: string | null) => {
      const area = isPinned(note) ? null : painArea(note);
      if (area) reports.push({ note, exerciseTitle: title, templateId, area, startMs, daysAgo });
    };
    for (const note of cleanNotes([w.description])) add(note, null, null);
    const here = new Set(w.exercises.map((e) => e.exercise_template_id));
    for (const ex of w.exercises) {
      if (seen.has(ex.exercise_template_id)) continue;
      for (const note of cleanNotes(noteTexts(ex))) {
        add(note, titles.get(ex.exercise_template_id) ?? ex.title, ex.exercise_template_id);
      }
    }
    here.forEach((id) => seen.add(id));
  }
  return reports;
}

const loadLine = (s: PastSession, kind: ExerciseKind, unit: WeightUnit) => {
  const i = topSetIndexes(s.sets, kind, unit)[0];
  return `${formatWeight(s.sets[i].weightKg ?? 0, unit)} × ${s.sets[i].reps ?? 0}`;
};

/**
 * The jump this lifter really makes on this exercise. Stacks and dumbbells rarely
 * move in tidy 2.5 kg steps, and a weight the gym does not have is no help.
 */
function learnedStep(
  sessions: PastSession[],
  ref: PastSession,
  kind: ExerciseKind,
  unit: WeightUnit,
  equipment: string | null | undefined,
  /** The lifter moves their own weight too, so what hangs on the belt is no light lift. */
  bodyweight: boolean
): number {
  const top = (s: PastSession) => toUnit(topWeight(s, kind, unit), unit);
  const fallback =
    equipment === "kettlebell" && unit === "kg"
      ? 4
      : defaultStep(bodyweight ? Infinity : top(ref), unit);
  if (kind !== "weight") return fallback;

  const reps = avg(topReps(ref, kind, unit));
  const oldestFirst = sessions
    .filter((s) => Math.abs(avg(topReps(s, kind, unit)) - reps) <= 3)
    .map(top)
    .reverse();
  const jumps: number[] = [];
  let best = oldestFirst[0] ?? 0;
  for (const weight of oldestFirst.slice(1)) {
    // Only new highs: coming back from a light week is not a normal jump.
    if (weight <= best) continue;
    const jump = Number((weight - best).toFixed(2));
    if (jump <= best * 0.25 && Number.isInteger(jump * 4)) jumps.push(jump);
    best = weight;
  }
  if (jumps.length > 0) return Math.min(...jumps.slice(-3));

  // 22, 26 or 44 kg: a rack that moves in twos.
  const all = sessions.flatMap((s) => s.sets.map((x) => toUnit(x.weightKg ?? 0, unit)));
  const inTwos =
    unit === "kg" &&
    equipment === "dumbbell" &&
    fallback > 2 &&
    all.every((w) => w % 2 === 0) &&
    all.some((w) => w % 2.5 !== 0);
  return inTwos ? 2 : fallback;
}

/** A machine that suddenly loads this much more is another machine, not progress. */
const ODD_JUMP = 1.5;
/** Small stacks move in big steps: 5 to 7.5 kg is an ordinary jump. */
const ODD_JUMP_KG = 10;

/**
 * The same stack can feel twice as light in another gym. One such workout must not
 * set the next target. Two in a row do: then it is simply the lifter's new machine.
 * A note such as "hotel gym" settles it whatever the numbers say.
 */
export function splitOddSessions(
  sessions: PastSession[],
  noted: (s: PastSession) => boolean = () => false
): { usual: PastSession[]; odd: PastSession[] } {
  const best = (s: PastSession) => {
    const weight = topWeight(s, "weight", "kg");
    return { weight, reps: Math.max(0, ...topReps(s, "weight", "kg")) };
  };
  const usual: PastSession[] = [];
  const odd: PastSession[] = [];
  for (let i = sessions.length - 1; i >= 0; i--) {
    const now = best(sessions[i]);
    const before = usual.slice(0, 2).map(best);
    const weight = Math.max(...before.map((b) => b.weight));
    const reps = Math.max(...before.map((b) => b.reps));
    const jumped = (w: number) => w >= weight * ODD_JUMP && w - weight >= ODD_JUMP_KG;
    const newer = i > 0 && !noted(sessions[i - 1]) ? best(sessions[i - 1]).weight : 0;
    const isOdd =
      noted(sessions[i]) ||
      (before.length === 2 &&
        weight > 0 &&
        jumped(now.weight) &&
        // Far fewer reps: a heavy day, where more weight is expected.
        now.reps * 2 > reps &&
        !jumped(newer));
    (isOdd ? odd : usual).unshift(sessions[i]);
  }
  return usual.length > 0 ? { usual, odd } : { usual: sessions, odd: [] };
}

export function buildCards(params: BuildCardsParams): BriefCard[] {
  const { source, recentWorkouts, pinnedNotes, configs, unit, nowMs } = params;
  const everPinned = new Set(
    [...pinnedNotes.map((n) => n.content), ...source.exercises.flatMap((e) => e.notes)].map(
      (n) => n.trim().toLowerCase()
    )
  );
  const reports = painReports(
    recentWorkouts,
    (note) => everPinned.has(note.toLowerCase()),
    new Map(source.exercises.map((e) => [e.templateId, e.title])),
    nowMs
  );
  const failed = new Set(params.failedIds ?? []);
  const labels = supersetLabels(source.exercises);
  /** Sets already used by an earlier block of the same exercise today. */
  const used = new Map<string, number>();

  return source.exercises.map((ex) => {
    const template = params.templates[ex.templateId];
    const history = params.historyByTemplate[ex.templateId] ?? [];
    const offset = used.get(ex.templateId) ?? 0;
    used.set(ex.templateId, offset + ex.plannedSets.length);
    const logged = pastSessions(ex.templateId, history, nowMs).map((s) =>
      s.sets.length > offset ? { ...s, sets: s.sets.slice(offset) } : s
    );
    // Free weights weigh the same everywhere. Stacks and machines do not.
    const isMachine = ["machine", "other"].includes(template?.equipment ?? "machine");
    const pinned = cleanNotes([
      ...pinnedNotes
        .filter((n) => n.exercise_template_id === ex.templateId)
        .map((n) => n.content),
      ...ex.notes,
    ]);
    // Hevy copies pinned notes into each workout; only new text is news.
    const pinnedKeys = new Set(pinned.map((n) => n.toLowerCase()));
    const gymNote = (id: string) => {
      const w = recentWorkouts.find((x) => x.id === id);
      return (
        [...notesFromWorkout(w, ex.templateId), ...cleanNotes([w?.description])].find(
          (n) => !pinnedKeys.has(n.toLowerCase()) && mentionsOtherGym(n)
        ) ?? null
      );
    };
    const split =
      template && isMachine && kindOf(template, ex.title, logged[0]?.sets ?? []) === "weight"
        ? splitOddSessions(logged, (s) => gymNote(s.workoutId) !== null)
        : { usual: logged, odd: [] };
    const sessions = params.countOtherGyms ? logged : split.usual;
    const odd = split.odd.includes(logged[0]) ? logged[0] : null;
    const latest = sessions[0] ?? null;
    /** What the lifter last wrote and when, even if the weights do not count. */
    const newest = logged[0] ?? null;

    const allPast = sessions.slice(0, 5).flatMap((s) => s.sets);
    const kind = kindOf(template, ex.title, latest ? latest.sets : allPast);
    const planned: PlannedSet[] =
      ex.plannedSets.length > 0
        ? ex.plannedSets
        : [{ setIndex: -1, weightKg: null, reps: null, durationSeconds: null, range: null }];

    const config = configs[configKey(source, ex.templateId)] ?? {};
    const ranges = resolveRanges(planned, config.range, latest, kind, unit);

    const latestWorkout = newest
      ? recentWorkouts.find((w) => w.id === newest.workoutId)
      : undefined;
    const fresh = notesFromWorkout(latestWorkout, ex.templateId).filter(
      (n) => !pinnedKeys.has(n.toLowerCase())
    );
    const painNote =
      newest && newest.daysAgo <= PAIN_NOTE_DAYS
        ? fresh.find(mentionsPain) ?? null
        : null;
    const areaPain =
      newest && !painNote
        ? reports.find(
            (r) =>
              r.templateId !== ex.templateId &&
              // Done again since then without a complaint: this one is fine.
              Date.parse(newest.startTime) <= r.startMs &&
              AREA_MUSCLES[r.area].includes(template?.primary_muscle_group ?? "")
          ) ?? null
        : null;
    const leftOut = odd !== null && !params.countOtherGyms;
    const otherGym =
      kind === "weight" && isMachine && !leftOut && !painNote && !areaPain && newest
        ? gymNote(newest.workoutId)
        : null;

    let signal: NoteSignal | null = null;
    let hold: string | null = null;
    if (painNote && newest) {
      signal = {
        kind: "pain",
        note: painNote,
        exerciseTitle: ex.title,
        area: painArea(painNote),
        daysAgo: newest.daysAgo,
      };
      hold = `Last time you wrote ${quote(painNote)}. Nothing goes up today.`;
    } else if (areaPain) {
      const { note, exerciseTitle, area, daysAgo } = areaPain;
      signal = { kind: "area", note, exerciseTitle, area, daysAgo };
      hold = `${area[0].toUpperCase()}${area.slice(1)} pain ${formatDaysAgo(daysAgo)}${
        exerciseTitle ? ` on ${exerciseTitle}` : ""
      }, so nothing goes up today.`;
    } else if (otherGym && latest) {
      signal = {
        kind: "gym",
        note: otherGym,
        exerciseTitle: ex.title,
        area: null,
        daysAgo: latest.daysAgo,
      };
      const usual = sessions
        .slice(1)
        .find((s) => !gymNote(s.workoutId));
      hold = `Last time was on other equipment, so nothing goes up yet.${
        usual ? ` Before that you did ${loadLine(usual, kind, unit)}, ${formatDaysAgo(usual.daysAgo)}.` : ""
      }`;
    }

    const base = {
      key: ex.key,
      position: ex.position,
      templateId: ex.templateId,
      title: ex.title,
      kind,
      isBarbell: template?.equipment === "barbell",
      supersetLabel: ex.supersetId === null ? null : labels.get(ex.supersetId)!,
      restSeconds: ex.restSeconds,
      hasCustomConfig: Boolean(config.range || config.step),
      plannedSets: ex.plannedSets,
      signal,
      odd,
      oddWorkoutIds: params.countOtherGyms ? [] : split.odd.map((s) => s.workoutId),
      setupNotes: [...pinned, ...fresh].filter((n) => n !== painNote && !isWarmupNote(n)),
    };

    if (failed.has(ex.templateId)) {
      return {
        ...base,
        range: null,
        step: config.step ?? defaultStep(20, unit),
        last: null,
        lastIsElsewhere: false,
        skipped: null,
        plan: {
          action: "unknown" as const,
          tag: "Not loaded",
          reason: null,
          why: "Hevy did not return your past sets for this one. Nothing will be changed.",
          sets: [],
        },
      };
    }

    const rangeShown: RepRange | null =
      kind === "weight" || kind === "reps" || kind === "assisted"
        ? {
            min: Math.min(...ranges.map((r) => r.min)),
            max: Math.max(...ranges.map((r) => r.max)),
          }
        : null;

    if (!latest) {
      return {
        ...base,
        range: rangeShown,
        step: config.step ?? defaultStep(20, unit),
        last: null,
        lastIsElsewhere: false,
        skipped: null,
        plan:
          kind === "reference"
            ? {
                action: "reference" as const,
                tag: "",
                reason: null,
                why: "No past sets yet. LiftBrief leaves cardio and carries as they are.",
                sets: [],
              }
            : planFirstTime(planned, ranges, kind),
      };
    }

    // After pain or on other equipment, start from exactly what happened last.
    const { ref, skipped, convert } =
      signal && signal.kind !== "area"
        ? { ref: latest, skipped: null, convert: false }
        : pickReference(sessions, rangeShown ?? ranges[0], source.title, kind, unit);
    const step =
      config.step ?? learnedStep(
        sessions,
        ref,
        kind,
        unit,
        template?.equipment,
        kind === "weight" && (template?.type.startsWith("bodyweight") ?? false)
      );
    const input: PlanInput = {
      kind,
      planned,
      ranges,
      sessions,
      ref,
      convert,
      step,
      unit,
      hold,
    };

    let plan: ExercisePlan;
    if (kind === "reference") {
      plan = {
        action: "reference",
        tag: "",
        reason: null,
        why: "Shown for reference. LiftBrief leaves cardio and carries as they are.",
        sets: [],
      };
    } else if (kind === "duration") {
      plan = planDuration(input);
    } else {
      plan = planReps(input);
    }

    if (odd && leftOut && !hold) {
      const usual = `${formatNumber(toUnit(topWeight(ref, kind, unit), unit))} ${unit}`;
      plan = {
        ...plan,
        why: gymNote(odd.workoutId)
          ? `Last time was at another gym. This builds on your usual ${usual}.`
          : `Last time was much heavier than usual, probably on another machine. This builds on your ${usual}.`,
      };
    }

    const custom = params.customWeights?.[ex.key];
    if (custom !== undefined && (kind === "weight" || kind === "assisted")) {
      plan = applyCustomWeight(plan, custom, ref, planned.length, kind, unit);
    }

    return {
      ...base,
      range: rangeShown,
      step,
      last: ref,
      lastIsElsewhere:
        ref.workoutTitle.toLowerCase() !== source.title.toLowerCase(),
      skipped,
      plan,
    };
  });
}

/** Move the heaviest sets to the weight the lifter chose, keep lighter sets. */
function applyCustomWeight(
  plan: ExercisePlan,
  weight: number,
  ref: PastSession,
  count: number,
  kind: ExerciseKind,
  unit: WeightUnit
): ExercisePlan {
  const rows = alignSets(ref.sets, count);
  const weights = plan.sets.map((s) => s.weightKg ?? 0);
  const top = kind === "assisted" ? Math.min(...weights) : Math.max(...weights);
  const weightKg = fromUnit(weight, unit);
  return {
    action: "custom",
    tag: "Your pick",
    reason: null,
    why: `You set ${formatNumber(weight)} ${unit} for today.`,
    sets: plan.sets.map((s, i) => {
      const next = sameWeight(s.weightKg, top, unit) ? weightKg : s.weightKg;
      return {
        ...s,
        weightKg: next,
        weightChanged: !sameWeight(next, rows[i].weightKg, unit),
      };
    }),
  };
}

export function topTargetWeight(card: BriefCard): number | null {
  const weights = card.plan.sets
    .map((s) => s.weightKg ?? 0)
    .filter((w) => w > 0);
  if (weights.length === 0) return null;
  return card.kind === "assisted" ? Math.min(...weights) : Math.max(...weights);
}

/** One sentence for the top of the page. */
export function summarize(cards: BriefCard[]): string {
  const count = (...actions: string[]) =>
    cards.filter((c) => actions.includes(c.plan.action)).length;
  const heavier = count("add_weight");
  const reps = count("add_rep");
  const more = reps + count("add_time");
  const gain = reps === more ? "an extra rep" : reps === 0 ? "more time" : "an extra rep or more time";
  const hold = count("repeat");
  const lighter = count("lighter");
  const fresh = cards.filter((c) => c.plan.action === "start");
  const isNew = fresh.filter((c) => c.plan.reason === "first_time").length;
  const parts: string[] = [];
  // "2 exercises get heavier, 1 stays the same": only the first part names the noun.
  const add = (n: number, one: string, many: string) => {
    if (n) parts.push(`${parts.length ? n : plural(n, "exercise")} ${n === 1 ? one : many}`);
  };
  add(heavier, "gets heavier", "get heavier");
  add(more, `gets ${gain}`, `get ${gain}`);
  add(hold, "stays the same", "stay the same");
  add(lighter, "gets lighter", "get lighter");
  add(fresh.length - isNew, "changes rep range", "change rep range");
  add(isNew, "is new", "are new");
  add(count("custom"), "is your own pick", "are your own pick");
  if (parts.length === 0) return plural(cards.length, "exercise");
  return `${parts.join(", ")}.`;
}
