export type WeightUnit = "kg" | "lbs";
export type DistanceUnit = "kilometers" | "miles";
export type SetType = "normal" | "warmup" | "dropset" | "failure";

export interface HevyUserInfo {
  id: string;
  username: string;
  name: string;
  url: string;
  weight_unit: WeightUnit;
  distance_unit: DistanceUnit;
  is_pro: boolean;
}

export interface HevyExerciseNote {
  id: string;
  content: string;
  created_at: string;
}

export interface HevyPinnedNote {
  id: string;
  exercise_template_id: string;
  content: string;
  created_at: string;
}

export interface HevyRepRange {
  start: number | null;
  end: number | null;
}

export interface HevyRoutineSet {
  index: number;
  type: SetType;
  weight_kg: number | null;
  reps: number | null;
  rep_range?: HevyRepRange | null;
  distance_meters?: number | null;
  duration_seconds?: number | null;
  custom_metric?: number | null;
}

export interface HevyRoutineExercise {
  index: number;
  title: string;
  rest_seconds: number | null;
  notes?: string | null;
  pinned_notes?: HevyExerciseNote[];
  exercise_template_id: string;
  superset_id: number | null;
  sets: HevyRoutineSet[];
}

export interface HevyRoutine {
  id: string;
  title: string;
  folder_id: number | null;
  /** Routine-level note. PUT accepts it, the documented GET response omits it. */
  notes?: string | null;
  updated_at: string;
  created_at: string;
  exercises: HevyRoutineExercise[];
}

export interface HevyWorkoutSet {
  index: number;
  type: SetType;
  weight_kg: number | null;
  reps: number | null;
  distance_meters?: number | null;
  duration_seconds?: number | null;
  rpe?: number | null;
  custom_metric?: number | null;
}

export interface HevyWorkoutExercise {
  index: number;
  title: string;
  notes?: string | null;
  pinned_notes?: HevyExerciseNote[];
  exercise_template_id: string;
  superset_id: number | null;
  sets: HevyWorkoutSet[];
}

export interface HevyWorkout {
  id: string;
  title: string;
  routine_id: string | null;
  description: string | null;
  start_time: string;
  end_time: string;
  updated_at?: string;
  created_at?: string;
  exercises: HevyWorkoutExercise[];
}

export interface HevyExerciseHistoryEntry {
  workout_id: string;
  workout_title: string;
  workout_start_time: string;
  workout_end_time: string;
  exercise_template_id: string;
  weight_kg: number | null;
  reps: number | null;
  distance_meters: number | null;
  duration_seconds: number | null;
  rpe: number | null;
  custom_metric: number | null;
  set_type: SetType;
}

/** Subset of GET /v1/exercise_templates/{id} that changes how a target is computed. */
export interface HevyExerciseTemplate {
  id: string;
  title: string;
  /** e.g. weight_reps, reps_only, bodyweight_reps, bodyweight_assisted_reps, duration, distance_duration */
  type: string;
  equipment?: string | null;
  primary_muscle_group?: string | null;
}

/** What LiftBrief can plan for an exercise. "reference" = shown, never changed. */
export type ExerciseKind =
  | "weight"
  | "reps"
  | "assisted"
  | "duration"
  | "reference";

export interface RepRange {
  min: number;
  max: number;
}

/** Per-exercise settings the lifter can change. Stored in localStorage only. */
export interface ExerciseConfig {
  range?: RepRange;
  /** Weight step in the lifter's own unit (kg or lbs). */
  step?: number;
}

export type ExerciseConfigMap = Record<string, ExerciseConfig>;

export interface PlannedSet {
  /** Position of this set inside the Hevy routine exercise (warm-ups included). */
  setIndex: number;
  weightKg: number | null;
  reps: number | null;
  durationSeconds: number | null;
  range: RepRange | null;
}

export interface SourceExercise {
  /** Stable key: a routine can hold the same exercise twice. */
  key: string;
  position: number;
  title: string;
  templateId: string;
  restSeconds: number | null;
  supersetId: number | null;
  plannedSets: PlannedSet[];
  notes: string[];
}

export interface SessionSource {
  id: string;
  kind: "routine" | "workout";
  title: string;
  updatedAt: string;
  exercises: SourceExercise[];
}

export interface SetLine {
  weightKg: number | null;
  reps: number | null;
  durationSeconds: number | null;
  distanceMeters: number | null;
  rpe: number | null;
}

export interface PastSession {
  workoutId: string;
  workoutTitle: string;
  startTime: string;
  daysAgo: number;
  sets: SetLine[];
}

export type PlanAction =
  | "add_weight"
  | "add_rep"
  | "add_time"
  | "repeat"
  | "lighter"
  | "start"
  | "custom"
  | "reference"
  | "unknown";

/** Why the plan is not simply "a bit more than last time". */
export type PlanReason =
  | "long_break"
  | "stuck"
  | "near_limit"
  | "unfinished"
  | "first_time"
  | "new_range";

export interface SetTarget {
  weightKg: number | null;
  reps: number | null;
  durationSeconds: number | null;
  weightChanged: boolean;
  repsChanged: boolean;
}

export interface ExercisePlan {
  action: PlanAction;
  /** Two or three words, e.g. "+2.5 kg". */
  tag: string;
  /** One plain sentence that says why. */
  why: string;
  /** Null when the plan just builds on last time, or a note explains it. */
  reason: PlanReason | null;
  sets: SetTarget[];
}

/** Parts of the body a lifter complains about in a note. */
export type BodyArea =
  | "knee"
  | "shoulder"
  | "elbow"
  | "wrist"
  | "lower back"
  | "upper back"
  | "neck"
  | "hip"
  | "chest"
  | "ankle";

/** Something the lifter wrote that should hold today's numbers back. */
export interface NoteSignal {
  /** pain = on this exercise, area = same body part elsewhere, gym = other equipment. */
  kind: "pain" | "area" | "gym";
  note: string;
  /** Exercise the note was written on. Null for a note on the whole workout. */
  exerciseTitle: string | null;
  area: BodyArea | null;
  daysAgo: number;
}

export interface BriefCard {
  key: string;
  position: number;
  templateId: string;
  title: string;
  kind: ExerciseKind;
  isBarbell: boolean;
  supersetLabel: string | null;
  restSeconds: number | null;
  range: RepRange | null;
  step: number;
  hasCustomConfig: boolean;
  plannedSets: PlannedSet[];
  /** The past session the target is based on. */
  last: PastSession | null;
  /** True when `last` was logged under a different workout name. */
  lastIsElsewhere: boolean;
  /** Newer session that was ignored because it used a different rep range. */
  skipped: PastSession | null;
  /** The newest session, when a note or its weight says it was at another gym. */
  odd: PastSession | null;
  /** Every workout left out for that reason, so they are not compared either. */
  oddWorkoutIds: string[];
  plan: ExercisePlan;
  /** Why the lifter's own words hold this one back, if they do. */
  signal: NoteSignal | null;
  setupNotes: string[];
}

export interface BootstrapPayload {
  mode: "live" | "demo";
  user: HevyUserInfo;
  routines: HevyRoutine[];
  /** True when the account has more routines than we loaded. */
  routinesTruncated: boolean;
  recentWorkouts: HevyWorkout[];
  pinnedNotes: HevyPinnedNote[];
}

export interface HistoryResponse {
  historyByTemplate: Record<string, HevyExerciseHistoryEntry[]>;
  templates: Record<string, HevyExerciseTemplate>;
  /** Exercises whose history could not be loaded. Never treat these as "new". */
  failedIds: string[];
}

/** New values for one set. Omitted keys stay exactly as they are in Hevy. */
export interface SetEdit {
  setIndex: number;
  weight_kg?: number | null;
  reps?: number | null;
  duration_seconds?: number | null;
}

export interface ExerciseEdit {
  position: number;
  templateId: string;
  sets: SetEdit[];
  /** string = write/replace the LiftBrief note, null = remove it, undefined = leave alone. */
  note?: string | null;
}

export interface LoadRequest {
  routineId: string;
  /** updated_at the lifter saw. A mismatch means the routine changed in Hevy meanwhile. */
  expectedUpdatedAt: string;
  edits: ExerciseEdit[];
}

export interface LoadResponse {
  routine: HevyRoutine;
  /** Edits that restore the previous values. */
  undo: ExerciseEdit[];
  /** False when Hevy returned different values than we sent. */
  verified: boolean;
}

export const LIFTBRIEF_NOTE_PREFIX = "[LiftBrief]";
