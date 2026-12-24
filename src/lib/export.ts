import { describeSets } from "./load";
import { cleanNotes } from "./notes";
import { BriefCard, HevyWorkout, WeightUnit } from "./types";
import { formatDaysAgo, formatDistance, formatDuration, formatWeight } from "./units";

const DAY = 86_400_000;

/**
 * Plain text for a coach or an AI chat. No name, username or ids: the reader
 * does not need them, and the lifter may paste this anywhere.
 */
export function buildShareText(params: {
  title: string;
  cards: BriefCard[];
  recentWorkouts: HevyWorkout[];
  unit: WeightUnit;
  nowMs: number;
}): string {
  const { title, cards, unit, nowMs } = params;
  const lines = [`# ${title}: plan for today`, ""];

  for (const card of cards) {
    lines.push(`## ${card.title}`);
    if (card.last) {
      const where = card.lastIsElsewhere ? `, in ${card.last.workoutTitle}` : "";
      lines.push(
        `- Last time (${formatDaysAgo(card.last.daysAgo)}${where}): ${describeSets(card.last.sets, unit)}`
      );
    }
    if (card.plan.sets.length > 0) {
      lines.push(`- Today: ${describeSets(card.plan.sets, unit)}`);
    }
    lines.push(`- Why: ${card.plan.why}`);
    for (const note of [card.signal?.kind === "pain" ? card.signal.note : null, ...card.setupNotes]) {
      if (note) lines.push(`- My note: ${note.replace(/\s+/g, " ")}`);
    }
    lines.push("");
  }

  const recent = params.recentWorkouts
    .filter((w) => Date.parse(w.start_time) >= nowMs - 28 * DAY)
    .sort((a, b) => Date.parse(b.start_time) - Date.parse(a.start_time));
  if (recent.length > 0) {
    // Say exactly what is covered: a busy lifter has more than we load.
    const oldest = recent[recent.length - 1].start_time.slice(0, 10);
    lines.push(`# My last ${recent.length} workouts (since ${oldest})`, "");
    for (const w of recent) {
      lines.push(`## ${w.start_time.slice(0, 10)} ${w.title}`.trimEnd());
      for (const ex of w.exercises) {
        const sets = ex.sets
          .filter((s) => s.type !== "warmup")
          .map((s) => {
            const parts = [
              s.weight_kg ? formatWeight(s.weight_kg, unit) : null,
              s.reps ? `${s.reps} reps` : null,
              s.duration_seconds ? formatDuration(s.duration_seconds) : null,
              s.distance_meters
                ? formatDistance(s.distance_meters, unit === "lbs" ? "miles" : "kilometers")
                : null,
            ].filter(Boolean);
            const extra = [
              s.type === "dropset" ? "drop set" : null,
              s.type === "failure" ? "to failure" : null,
              s.rpe ? `RPE ${s.rpe}` : null,
            ].filter(Boolean);
            return `${parts.join(" × ")}${extra.length ? ` (${extra.join(", ")})` : ""}`;
          })
          .filter((s) => s.length > 0);
        if (sets.length === 0) continue;
        const notes = cleanNotes(
          ex.pinned_notes ? ex.pinned_notes.map((n) => n.content) : [ex.notes]
        );
        lines.push(
          `- ${ex.title}: ${sets.join(", ")}${notes.length ? `. Note: ${notes.join(" / ")}` : ""}`
        );
      }
      lines.push("");
    }
  }

  lines.push(
    "# My question",
    "Look at the plan and my recent training. Is any jump too big, is anything stalling, and what should I watch out for today? Keep it short."
  );
  return lines.join("\n");
}
