import {
  LONG_BREAK_DAYS,
  NEAR_LIMIT_RPE,
  STUCK_SESSIONS,
  matchesSource,
  newestFirst,
  summarize,
} from "./engine";
import { cleanNotes, isWarmupNote, mentionsChestPain, mentionsPain, quote } from "./notes";
import { BriefCard, HevyWorkout, PlanReason, SessionSource } from "./types";
import { calendarDaysBetween, formatDaysAgo, formatDuration } from "./units";

/** What to know before the first set. Every line comes from the lifter's own log. */
export interface Briefing {
  /** How last time went and what that means for today. Null without a past workout. */
  opening: string | null;
  today: string;
  /** What in the numbers changes the plan: a break, no progress, a near miss. */
  why: string[];
  careful: string[];
  /** The lifter wrote about chest pain. No app should plan around that. */
  seeDoctor: boolean;
  last: string | null;
  /** Machines last used at another gym, where the same number means another load. */
  otherGym: string | null;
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

/** One line per reason, so five exercises after a break do not read as five problems. */
function whyLines(
  cards: BriefCard[],
  names: (title: string) => string,
  workouts: HevyWorkout[],
  nowMs: number
): string[] {
  const planned = cards.filter((c) => c.plan.sets.length > 0);
  const because = (reason: PlanReason) => planned.filter((c) => c.plan.reason === reason);
  const who = (group: BriefCard[]) => {
    const titles = unique(group.map((c) => names(c.title)));
    if (titles.length > 1 && group.length === planned.length) return "Every exercise";
    return titles.length > 3 ? `${titles.length} exercises` : list(titles);
  };
  const lines: string[] = [];
  const say = (group: BriefCard[], text: string) => {
    if (group.length > 0) lines.push(`${who(group)}: ${text}`);
  };

  const away = because("long_break");
  if (away.length > 0) {
    const newest = newestFirst(workouts)[0];
    const daysOff = newest ? calendarDaysBetween(Date.parse(newest.start_time), nowMs) : 0;
    const then = away.some((c) => c.plan.action !== "repeat")
      ? "Start lighter and build back up."
      : "Match your old numbers first.";
    const when = unique(away.map((c) => formatDaysAgo(c.last?.daysAgo ?? LONG_BREAK_DAYS)));
    if (daysOff >= LONG_BREAK_DAYS) {
      lines.push(`Your last workout was ${formatDaysAgo(daysOff)}. ${then}`);
    } else {
      say(
        away,
        `${when.length === 1 ? `last done ${when[0]}` : `not done for ${LONG_BREAK_DAYS / 7} weeks or more`}. ${then}`
      );
    }
  }
  say(
    because("stuck"),
    `same weight and no extra reps for ${STUCK_SESSIONS} workouts. Drop about 10% and build back up.`
  );
  say(
    because("near_limit"),
    `every rep done, but close to your limit (RPE ${NEAR_LIMIT_RPE} or more). Repeat it once before going up.`
  );
  say(because("unfinished"), "sets were missing last time. Finish them all before going up.");
  say(because("new_range"), "new rep range, so the weight is an estimate from your last sets.");
  const first = because("first_time");
  const hasNumbers = (c: BriefCard) =>
    c.plan.sets.some((s) => s.weightKg || (c.kind !== "weight" && (s.reps || s.durationSeconds)));
  say(first.filter(hasNumbers), "no past sets in Hevy, so the numbers come from your routine.");
  say(
    first.filter((c) => c.kind === "weight" && !hasNumbers(c)),
    "no past sets in Hevy. Pick a weight you could lift two more times than asked."
  );
  say(
    first.filter((c) => c.kind !== "weight" && !hasNumbers(c)),
    "no past sets in Hevy. Stop while your form is still clean."
  );
  return lines;
}

const workingSets = (w: HevyWorkout) =>
  w.exercises.flatMap((e) => e.sets).filter((s) => s.type !== "warmup");

/** 1 better, -1 worse, 0 the same, null when the two do not compare. */
function compare(card: BriefCard, now: HevyWorkout, then: HevyWorkout): number | null {
  if ([now.id, then.id].some((id) => card.oddWorkoutIds.includes(id))) return null;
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

/** What got better and what got weaker between the last two times. */
function progress(cards: BriefCard[], names: (title: string) => string, now: HevyWorkout, then: HevyWorkout) {
  const results = cards.map((card) => ({ title: names(card.title), c: compare(card, now, then) }));
  const pick = (c: number) => unique(results.filter((r) => r.c === c).map((r) => r.title));
  return {
    up: pick(1),
    down: pick(-1),
    same: pick(0),
    compared: unique(results.filter((r) => r.c !== null).map((r) => r.title)),
  };
}

function openingLine(
  source: SessionSource,
  cards: BriefCard[],
  names: (title: string) => string,
  workouts: HevyWorkout[],
  nowMs: number
): string | null {
  const signals = cards.flatMap((c) => (c.signal && c.signal.kind !== "gym" ? [c.signal] : []));
  if (signals.some((s) => mentionsChestPain(s.note))) {
    return "You wrote about chest pain. Read the note below before you train.";
  }
  if (signals.length > 0) {
    const latest = signals.reduce((a, b) => (b.daysAgo < a.daysAgo ? b : a));
    const what = latest.area
      ? `your ${latest.area}`
      : latest.exerciseTitle
        ? names(latest.exerciseTitle)
        : "a problem";
    const held = unique(
      cards
        .filter((c) => c.signal?.note === latest.note && ["repeat", "lighter"].includes(c.plan.action))
        .map((c) => names(c.title))
    );
    const then =
      held.length === 0
        ? "so start easy and see how it feels"
        : `so ${held.length > 2 ? `${held.length} exercises do` : `${list(held)} ${held.length > 1 ? "do" : "does"}`} not go up today`;
    return `You flagged ${what} ${formatDaysAgo(latest.daysAgo)}, ${then}.`;
  }

  const [last, before] = newestFirst(workouts).filter((w) => matchesSource(w, source));
  if (!last) return null;
  const daysAgo = calendarDaysBetween(Date.parse(last.start_time), nowMs);
  if (daysAgo <= 0) return "You already did this one today. These numbers are for next time.";
  if (daysAgo >= LONG_BREAK_DAYS) {
    return "It has been a while. Today is about getting back into it.";
  }
  const { up, down, compared } = before
    ? progress(cards, names, last, before)
    : { up: [], down: [], compared: [] };
  const went =
    compared.length === 0
      ? null
      : up.length > down.length
        ? "Strong session last time"
        : down.length > up.length
          ? "Last time was a tougher day"
          : "Steady session last time";
  const notesOf = (w: HevyWorkout) =>
    cleanNotes([
      w.description,
      ...w.exercises.flatMap((e) => [e.notes, ...(e.pinned_notes ?? []).map((n) => n.content)]),
    ]);
  // Only what the notes say, and only to lifters who write any. Silence proves nothing.
  const clear = workouts.some((w) => notesOf(w).length > 0) && !notesOf(last).some(mentionsPain);
  const facts = went
    ? `${went}${clear ? `${down.length > up.length ? ", but" : " and"} no pain in your notes` : ""}.`
    : clear
      ? "No pain in your notes from last time."
      : null;
  if (!facts) return null;
  const goesUp = cards.some((c) => ["add_weight", "add_rep", "add_time"].includes(c.plan.action));
  return `${facts} ${goesUp ? "Good to push on today." : "Today you hold steady."}`;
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
  // After a break, how that day compared says nothing about today.
  const daysAgo = calendarDaysBetween(Date.parse(last.start_time), nowMs);
  if (!before || daysAgo >= LONG_BREAK_DAYS) return line;

  const { up, down, same, compared } = progress(cards, names, last, before);
  if (up.length > 2 && up.length === compared.length && down.length === 0) {
    return `${line} Every exercise was better than the time before.`;
  }
  const changes = [
    up.length > 0 ? `Better than the time before: ${list(up)}.` : null,
    down.length > 0 ? `Weaker${up.length > 0 ? "" : " than the time before"}: ${list(down)}.` : null,
  ].filter(Boolean);
  if (changes.length > 0) return `${line} ${changes.join(" ")}`;
  return same.length > 0 ? `${line} Same numbers as the time before.` : line;
}

function otherGymLine(cards: BriefCard[], names: (title: string) => string): string | null {
  const away = cards.filter((c) => c.odd);
  if (away.length === 0) return null;
  const titles = unique(away.map((c) => names(c.title)));
  const who = titles.length > 3 ? `${titles.length} exercises` : list(titles);
  return away.some((c) => c.oddWorkoutIds.length > 0)
    ? `${who}: last time does not match your usual machine, so it is left out. Today builds on your usual numbers.`
    : `${who}: last time does not match your usual machine, but it counts. Check the weight on your first set.`;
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
    opening: openingLine(source, cards, names, recentWorkouts, nowMs),
    today: summarize(cards),
    why: whyLines(cards, names, recentWorkouts, nowMs),
    careful: carefulLines(cards, names),
    seeDoctor: cards.some((c) => c.signal && mentionsChestPain(c.signal.note)),
    last: lastTime(source, cards, names, recentWorkouts, nowMs),
    otherGym: otherGymLine(cards, names),
    // Pinned to one exercise in Hevy, so it moves when the order changes.
    warmup: cleanNotes(source.exercises.flatMap((e) => e.notes))
      .filter(isWarmupNote)
      .map((note) => note.replace(/^[^:\n]{0,14}:\s*(?=\S)/, "")),
  };
}
