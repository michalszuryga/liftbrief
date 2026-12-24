import { isLiftBriefNote } from "./notes";
import {
  BriefCard,
  ExerciseEdit,
  HevyRoutine,
  HevyRoutineExercise,
  HevyRoutineSet,
  LIFTBRIEF_NOTE_PREFIX,
  SetEdit,
  SetTarget,
  WeightUnit,
} from "./types";
import { formatDuration, formatNumber, sameWeight, toUnit } from "./units";

// ---------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------

type SetLike = Pick<SetTarget, "weightKg" | "reps" | "durationSeconds">;

/** "95 kg × 6, 6, 6" or "60 kg × 10, 80 kg × 8". */
export function describeSets(sets: SetLike[], unit: WeightUnit): string {
  if (sets.length === 0) return "";
  const amount = (s: SetLike) =>
    s.durationSeconds && !s.reps ? formatDuration(s.durationSeconds) : `${s.reps ?? "–"}`;
  const weight = (s: SetLike) =>
    s.weightKg ? `${formatNumber(toUnit(s.weightKg, unit))} ${unit}` : null;
  const first = weight(sets[0]);
  if (sets.every((s) => weight(s) === first)) {
    const list = sets.map(amount).join(", ");
    if (first) return `${first} × ${list}`;
    return sets.some((s) => s.reps) ? `${list} reps` : list;
  }
  return sets
    .map((s) => (weight(s) ? `${weight(s)} × ${amount(s)}` : amount(s)))
    .join(", ");
}

/**
 * The note shown on the exercise inside the routine. A pain note stays private:
 * routines can be shared, so we never copy the lifter's words into them.
 */
export function noteFor(card: BriefCard, unit: WeightUnit): string {
  const why = card.signal ? `${card.plan.tag}.` : card.plan.why;
  return `${LIFTBRIEF_NOTE_PREFIX} ${describeSets(card.plan.sets, unit)}. ${why}`;
}

// ---------------------------------------------------------------------------
// From plan to edits
// ---------------------------------------------------------------------------

function setEditsFor(card: BriefCard, unit: WeightUnit): SetEdit[] {
  if (!card.last || card.plan.sets.length === 0) return [];
  const edits: SetEdit[] = [];
  card.plannedSets.forEach((planned, i) => {
    const target = card.plan.sets[i];
    if (!target || planned.setIndex < 0) return;
    const edit: SetEdit = { setIndex: planned.setIndex };
    if (target.weightKg && !sameWeight(target.weightKg, planned.weightKg, unit)) {
      edit.weight_kg = target.weightKg;
    }
    // A rep range is the lifter's own programming. Leave it, the note has the aim.
    if (target.reps && !planned.range && target.reps !== planned.reps) {
      edit.reps = target.reps;
    }
    if (
      card.kind === "duration" &&
      target.durationSeconds &&
      target.durationSeconds !== planned.durationSeconds
    ) {
      edit.duration_seconds = target.durationSeconds;
    }
    if (Object.keys(edit).length > 1) edits.push(edit);
  });
  return edits;
}

/** What loading this card would change. Null when Hevy already matches. */
export function editFor(
  card: BriefCard,
  routine: HevyRoutine,
  unit: WeightUnit,
  withNote: boolean
): ExerciseEdit | null {
  if (!card.last || card.plan.sets.length === 0) return null;
  const sets = setEditsFor(card, unit);
  const current = ordered(routine.exercises)[card.position];
  const currentNote =
    routineNotes(current).find((n) => isLiftBriefNote(n)) ?? null;
  // A note on an exercise that stays as it is would only be clutter. With a rep
  // range the sets do not show today's reps, so there the note is needed.
  const note = withNote ? noteFor(card, unit) : null;
  const aimHidden = card.plannedSets.some((p) => p.range && p.setIndex >= 0);
  // Loading moves the routine, and with it the reason we give. As long as the
  // numbers in the note are today's, leave it: otherwise loading never ends.
  const head = `${LIFTBRIEF_NOTE_PREFIX} ${describeSets(card.plan.sets, unit)}. `;
  const upToDate = note !== null && sets.length === 0 && currentNote?.startsWith(head);
  const wanted = upToDate ? currentNote : sets.length > 0 || aimHidden ? note : null;
  const noteChanges = currentNote !== wanted;
  if (sets.length === 0 && !noteChanges) return null;
  return {
    position: card.position,
    templateId: card.templateId,
    sets,
    ...(noteChanges ? { note: wanted } : {}),
  };
}

// ---------------------------------------------------------------------------
// Merging edits into a routine
// ---------------------------------------------------------------------------

export class RoutineMismatchError extends Error {}

function ordered<T extends { index: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.index - b.index);
}

function routineNotes(ex: HevyRoutineExercise | undefined): string[] {
  if (!ex) return [];
  if (ex.pinned_notes) return ex.pinned_notes.map((n) => n.content);
  return ex.notes ? [ex.notes] : [];
}

const int = (v: number | null | undefined) =>
  v === null || v === undefined ? null : Math.round(v);

function putSet(set: HevyRoutineSet, edit: SetEdit | undefined) {
  const pick = <K extends "weight_kg" | "reps" | "duration_seconds">(key: K) =>
    edit && edit[key] !== undefined ? edit[key]! : set[key] ?? null;
  return {
    type: set.type,
    weight_kg: pick("weight_kg"),
    reps: int(pick("reps")),
    distance_meters: int(set.distance_meters),
    duration_seconds: int(pick("duration_seconds")),
    custom_metric: set.custom_metric ?? null,
    ...(set.rep_range ? { rep_range: set.rep_range } : {}),
  };
}

/**
 * PUT /v1/routines/{id} replaces the whole routine, so the body must carry
 * everything we read, with only the edited values swapped in.
 */
export function toPutBody(routine: HevyRoutine, edits: ExerciseEdit[]) {
  const exercises = ordered(routine.exercises);
  for (const edit of edits) {
    const target = exercises[edit.position];
    if (!target || target.exercise_template_id !== edit.templateId) {
      throw new RoutineMismatchError("The routine has different exercises now.");
    }
    if (edit.sets.some((s) => !target.sets[s.setIndex])) {
      throw new RoutineMismatchError("The routine has a different number of sets now.");
    }
  }
  return {
    routine: {
      title: routine.title,
      folder_id: routine.folder_id ?? null,
      // Not in Hevy's documented response. Pass it back if it ever shows up.
      ...(typeof routine.notes === "string" ? { notes: routine.notes } : {}),
      exercises: exercises.map((ex, position) => {
        const edit = edits.find((e) => e.position === position);
        const kept = routineNotes(ex).filter((n) => n.trim().length > 0);
        const notes =
          edit?.note === undefined
            ? kept
            : [
                ...kept.filter((n) => !isLiftBriefNote(n)),
                ...(edit.note ? [edit.note] : []),
              ];
        return {
          exercise_template_id: ex.exercise_template_id,
          superset_id: ex.superset_id ?? null,
          rest_seconds: ex.rest_seconds ?? null,
          pinned_notes: notes.map((content) => ({ content })),
          sets: ex.sets.map((set, i) =>
            putSet(set, edit?.sets.find((s) => s.setIndex === i))
          ),
        };
      }),
    },
  };
}

/** Edits that put the previous values back. */
export function undoFor(routine: HevyRoutine, edits: ExerciseEdit[]): ExerciseEdit[] {
  const exercises = ordered(routine.exercises);
  return edits.map((edit) => {
    const ex = exercises[edit.position];
    return {
      position: edit.position,
      templateId: edit.templateId,
      sets: edit.sets.map((s) => {
        const before = ex.sets[s.setIndex];
        return {
          setIndex: s.setIndex,
          ...(s.weight_kg !== undefined ? { weight_kg: before.weight_kg ?? null } : {}),
          ...(s.reps !== undefined ? { reps: before.reps ?? null } : {}),
          ...(s.duration_seconds !== undefined
            ? { duration_seconds: before.duration_seconds ?? null }
            : {}),
        };
      }),
      ...(edit.note !== undefined
        ? { note: routineNotes(ex).find((n) => isLiftBriefNote(n)) ?? null }
        : {}),
    };
  });
}

/** Did Hevy keep everything, changed values and untouched ones alike? */
export function sameRoutine(
  sent: ReturnType<typeof toPutBody>,
  received: HevyRoutine
): boolean {
  const round = (body: ReturnType<typeof toPutBody>) =>
    JSON.stringify(body.routine.exercises, (_key, value) =>
      typeof value === "number" ? Math.round(value * 50) / 50 : value
    );
  return (
    sent.routine.title === received.title &&
    round(sent) === round(toPutBody(received, []))
  );
}

/** Local stand-in for Hevy, used by the sample accounts. */
export function applyLocally(
  routine: HevyRoutine,
  edits: ExerciseEdit[],
  nowIso: string
): HevyRoutine {
  const body = toPutBody(routine, edits).routine;
  const exercises = ordered(routine.exercises);
  return {
    ...routine,
    updated_at: nowIso,
    exercises: body.exercises.map((ex, i) => ({
      ...exercises[i],
      notes: null,
      pinned_notes: ex.pinned_notes.map((n, j) => ({
        id: `${i}-${j}`,
        content: n.content,
        created_at: nowIso,
      })),
      sets: ex.sets.map((s, j) => ({ ...exercises[i].sets[j], ...s })),
    })),
  };
}

// ---------------------------------------------------------------------------
// Input checks (the API route does not trust the browser)
// ---------------------------------------------------------------------------

const isIndex = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 0 && (v as number) < 100;

function cleanNumber(v: unknown, max: number, whole: boolean): number | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > max) {
    throw new RoutineMismatchError("Invalid number in the request.");
  }
  return whole ? Math.round(v) : v;
}

export function parseEdits(input: unknown): ExerciseEdit[] {
  if (!Array.isArray(input) || input.length === 0 || input.length > 60) {
    throw new RoutineMismatchError("Nothing to load.");
  }
  return input.map((raw) => {
    const e = raw as Partial<ExerciseEdit>;
    if (!isIndex(e.position) || typeof e.templateId !== "string" || !Array.isArray(e.sets)) {
      throw new RoutineMismatchError("Invalid exercise in the request.");
    }
    if (e.note !== undefined && e.note !== null) {
      if (typeof e.note !== "string" || !isLiftBriefNote(e.note)) {
        throw new RoutineMismatchError("LiftBrief only writes its own notes.");
      }
    }
    return {
      position: e.position,
      templateId: e.templateId,
      ...(e.note !== undefined ? { note: e.note === null ? null : e.note.slice(0, 1000) } : {}),
      sets: e.sets.map((s) => {
        if (!s || !isIndex(s.setIndex)) {
          throw new RoutineMismatchError("Invalid set in the request.");
        }
        const weight = cleanNumber(s.weight_kg, 1500, false);
        const reps = cleanNumber(s.reps, 1000, true);
        const duration = cleanNumber(s.duration_seconds, 86_400, true);
        return {
          setIndex: s.setIndex,
          ...(weight !== undefined ? { weight_kg: weight } : {}),
          ...(reps !== undefined ? { reps } : {}),
          ...(duration !== undefined ? { duration_seconds: duration } : {}),
        };
      }),
    };
  });
}

// ---------------------------------------------------------------------------
// Turning a past workout into a new routine (accounts without routines)
// ---------------------------------------------------------------------------

export interface NewRoutine {
  title: string;
  exercises: Array<{
    exercise_template_id: string;
    superset_id: number | null;
    rest_seconds: number | null;
    pinned_notes: Array<{ content: string }>;
    sets: Array<{
      type: "normal";
      weight_kg: number | null;
      reps: number | null;
      duration_seconds: number | null;
      rep_range?: { start: number; end: number };
    }>;
  }>;
}

export function newRoutineFrom(
  title: string,
  cards: BriefCard[],
  supersetIds: Array<number | null>,
  unit: WeightUnit,
  withNote: boolean
): NewRoutine {
  return {
    title,
    exercises: cards.map((card, i) => ({
      exercise_template_id: card.templateId,
      superset_id: supersetIds[i] ?? null,
      rest_seconds: null,
      pinned_notes:
        withNote && card.last && card.plan.sets.length > 0
          ? [{ content: noteFor(card, unit) }]
          : [],
      sets:
        card.plan.sets.length > 0
          ? card.plan.sets.map((s) => ({
              type: "normal" as const,
              weight_kg: s.weightKg,
              reps: s.reps,
              duration_seconds: s.durationSeconds,
              // Without a range, "8 reps" today would read as "always 8" next time.
              ...(card.range && card.range.min < card.range.max
                ? { rep_range: { start: card.range.min, end: card.range.max } }
                : {}),
            }))
          : [{ type: "normal" as const, weight_kg: null, reps: null, duration_seconds: null }],
    })),
  };
}

export function parseNewRoutine(input: unknown): NewRoutine {
  const r = input as Partial<NewRoutine> | null;
  if (!r || typeof r.title !== "string" || !Array.isArray(r.exercises)) {
    throw new RoutineMismatchError("Invalid routine in the request.");
  }
  if (r.exercises.length === 0 || r.exercises.length > 60) {
    throw new RoutineMismatchError("A routine needs at least one exercise.");
  }
  return {
    title: r.title.trim().slice(0, 100) || "LiftBrief routine",
    exercises: r.exercises.map((e) => {
      if (typeof e?.exercise_template_id !== "string" || !Array.isArray(e.sets)) {
        throw new RoutineMismatchError("Invalid exercise in the request.");
      }
      return {
        exercise_template_id: e.exercise_template_id,
        superset_id: Number.isInteger(e.superset_id) ? e.superset_id : null,
        rest_seconds: null,
        pinned_notes: (Array.isArray(e.pinned_notes) ? e.pinned_notes : [])
          .filter((n) => typeof n?.content === "string" && isLiftBriefNote(n.content))
          .map((n) => ({ content: n.content.slice(0, 1000) })),
        sets: e.sets.slice(0, 50).map((s) => ({
          type: "normal" as const,
          weight_kg: cleanNumber(s.weight_kg ?? null, 1500, false) ?? null,
          reps: cleanNumber(s.reps ?? null, 1000, true) ?? null,
          duration_seconds: cleanNumber(s.duration_seconds ?? null, 86_400, true) ?? null,
          ...(isIndex(s.rep_range?.start) && isIndex(s.rep_range?.end)
            ? { rep_range: { start: s.rep_range.start, end: s.rep_range.end } }
            : {}),
        })),
      };
    }),
  };
}

