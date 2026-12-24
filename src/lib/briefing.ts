import { matchesSource, newestFirst, summarize } from "./engine";
import { cleanNotes, isWarmupNote, mentionsChestPain, quote } from "./notes";
import { BriefCard, HevyWorkout, SessionSource } from "./types";
import { calendarDaysBetween, formatDaysAgo, formatDuration } from "./units";

/** What to know before the first set. Every line comes from the lifter's own log. */
export interface Briefing {
  today: string;
  careful: string[];
  /** The lifter wrote about chest pain. No app should plan around that. */
  seeDoctor: boolean;
  last: string | null;
  warmup: string[];
}

const list = (names: string[]) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

const unique = (names: string[]) => [...new Set(names)];

function carefulLines(cards: BriefCard[], names: (title: string) => string): string[] {
  const lines: string[] = [];
  const byNote = new Map<string, BriefCard[]>();
  for (const card of cards) {
    if (!card.signal || card.signal.kind === "gym") continue;
    const key = `${card.signal.exerciseTitle}:${card.signal.note}`;
    byNote.set(key, [...(byNote.get(key) ?? []), card]);
  }
  for (const group of byNote.values()) {
    const { note, daysAgo } = group[0].signal!;
    const on = group[0].signal!.exerciseTitle;
    const exerciseTitle = on && names(on);
    // Not for exercises where the lifter chose today's weight themselves.
    const held = unique(
      group.filter((c) => c.plan.action === "repeat").map((c) => names(c.title))
    );
    const others = held.filter((title) => title !== exerciseTitle);
    const where = [
      others.length < held.length ? "there" : null,
      others.length > 0 ? `on ${list(others)}` : null,
    ].filter(Boolean);
    lines.push(
      `${quote(note)}, ${formatDaysAgo(daysAgo)}${exerciseTitle ? ` on ${exerciseTitle}` : ""}.${
        where.length ? ` No increase ${where.join(" or ")}.` : ""
      }`
    );
  }
  const elsewhere = unique(
    cards.filter((c) => c.signal?.kind === "gym").map((c) => names(c.title))
  );
  if (elsewhere.length > 0) {
    lines.push(
      `${list(elsewhere)}: last time on other equipment. Check the weight on your first set.`
    );
  }
  return lines;
}

const workingSets = (w: HevyWorkout) =>
  w.exercises.flatMap((e) => e.sets).filter((s) => s.type !== "warmup");

/** 1 better, -1 worse, 0 the same, null when the two do not compare. */
function compare(card: BriefCard, now: HevyWorkout, then: HevyWorkout): number | null {
  const setsOf = (w: HevyWorkout) =>
    w.exercises
      .filter((e) => e.exercise_template_id === card.templateId)
      .flatMap((e) => e.sets)
      .filter((s) => s.type !== "warmup" && s.type !== "dropset");
  const [a, b] = [setsOf(now), setsOf(then)];
  if (a.length === 0 || b.length === 0 || card.signal?.kind === "gym") return null;

  const sum = (values: Array<number | null | undefined>) =>
    values.reduce<number>((total, v) => total + (v ?? 0), 0);
  if (card.kind === "duration") {
    return Math.sign(sum(a.map((s) => s.duration_seconds)) - sum(b.map((s) => s.duration_seconds)));
  }
  if (card.kind === "reps") {
    return Math.sign(sum(a.map((s) => s.reps)) - sum(b.map((s) => s.reps)));
  }
  if (card.kind !== "weight" && card.kind !== "assisted") return null;

  const top = (sets: typeof a) => {
    const weights = sets.map((s) => s.weight_kg ?? 0);
    const weight = card.kind === "assisted" ? Math.min(...weights) : Math.max(...weights);
    const reps = sets.filter((s) => (s.weight_kg ?? 0) === weight).map((s) => s.reps);
    return { weight, reps: sum(reps), best: Math.max(...reps.map((r) => r ?? 0)) };
  };
  const [x, y] = [top(a), top(b)];
  const heavier = Math.sign(x.weight - y.weight) * (card.kind === "assisted" ? -1 : 1);
  if (heavier === 0) return Math.sign(x.reps - y.reps);
  // Lighter for clearly more reps is another way to train, not a step back.
  if (heavier < 0 && x.best >= y.best + 3) return null;
  return heavier;
}

function lastTime(
  source: SessionSource,
  cards: BriefCard[],
  names: (title: string) => string,
  workouts: HevyWorkout[],
  nowMs: number
): string | null {
  const [last, before] = newestFirst(workouts).filter((w) => matchesSource(w, source));
  if (!last) return null;
  const sets = workingSets(last).length;
  const seconds = (Date.parse(last.end_time) - Date.parse(last.start_time)) / 1000;
  const facts = [
    formatDaysAgo(calendarDaysBetween(Date.parse(last.start_time), nowMs)),
    // Longer than this and the workout was simply never stopped.
    seconds >= 300 && seconds <= 4 * 3600
      ? formatDuration(Math.round(seconds / 60) * 60)
      : null,
    `${sets} ${sets === 1 ? "set" : "sets"}`,
  ].filter(Boolean);
  const text = facts.join(", ");
  const line = `${text[0].toUpperCase()}${text.slice(1)}.`;
  if (!before) return line;

  const results = cards.map((card) => ({ title: names(card.title), c: compare(card, last, before) }));
  const pick = (c: number) => unique(results.filter((r) => r.c === c).map((r) => r.title));
  const [up, down] = [pick(1), pick(-1)];
  const compared = unique(results.filter((r) => r.c !== null).map((r) => r.title));
  if (up.length > 2 && up.length === compared.length && down.length === 0) {
    return `${line} Every exercise was better than the time before.`;
  }
  const changes = [
    up.length > 0 ? `Better than the time before: ${list(up)}.` : null,
    down.length > 0 ? `Weaker${up.length > 0 ? "" : " than the time before"}: ${list(down)}.` : null,
  ].filter(Boolean);
  if (changes.length > 0) return `${line} ${changes.join(" ")}`;
  return results.some((r) => r.c === 0) ? `${line} Same numbers as the time before.` : line;
}

/** "Leg Press (Machine)" reads as "Leg Press" when nothing else today has that name. */
function shortNames(cards: BriefCard[]): (title: string) => string {
  const base = (title: string) => title.replace(/\s*\([^)]*\)$/, "") || title;
  const titles = unique(cards.map((c) => c.title));
  return (title) =>
    titles.filter((t) => base(t) === base(title) && t !== title).length > 0 ? title : base(title);
}

export function buildBriefing(params: {
  source: SessionSource;
  cards: BriefCard[];
  recentWorkouts: HevyWorkout[];
  nowMs: number;
}): Briefing {
  const { source, cards, recentWorkouts, nowMs } = params;
  const names = shortNames(cards);
  return {
    today: summarize(cards),
    careful: carefulLines(cards, names),
    seeDoctor: cards.some((c) => c.signal && mentionsChestPain(c.signal.note)),
    last: lastTime(source, cards, names, recentWorkouts, nowMs),
    // Pinned to one exercise in Hevy, so it moves when the order changes.
    warmup: cleanNotes(source.exercises.flatMap((e) => e.notes))
      .filter(isWarmupNote)
      .map((note) => note.replace(/^[^:\n]{0,14}:\s*(?=\S)/, "")),
  };
}
