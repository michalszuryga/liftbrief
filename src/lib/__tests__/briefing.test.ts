import { describe, expect, it } from "vitest";
import { buildBriefing } from "../briefing";
import { DEMO_NOW_MS, getDemoAccount } from "../demo-data";
import { buildCards, buildSources } from "../engine";
import { noteFor } from "../load";
import { HevyExerciseTemplate, HevyRoutine, HevyWorkout } from "../types";
import { NOW, S, ago, three } from "./helpers";

const TEMPLATES: Record<string, HevyExerciseTemplate> = Object.fromEntries(
  (
    [
      ["curl", "Seated Leg Curl", "machine", "hamstrings"],
      ["ext", "Leg Extension", "machine", "quadriceps"],
      ["row", "Dumbbell Row", "dumbbell", "upper_back"],
      ["push", "Triceps Pushdown", "machine", "triceps"],
      ["bell", "Kettlebell Swing", "kettlebell", "glutes"],
    ] as const
  ).map(([id, title, equipment, muscle]) => [
    id,
    { id, title, type: "weight_reps", equipment, primary_muscle_group: muscle },
  ])
);

type Done = { sets: S[]; note?: string };

function workout(daysAgo: number, done: Record<string, Done>, extra: Partial<HevyWorkout> = {}): HevyWorkout {
  return {
    id: `w${daysAgo}`,
    title: "Leg Day",
    routine_id: "r1",
    description: null,
    start_time: ago(daysAgo),
    end_time: new Date(Date.parse(ago(daysAgo)) + 3_480_000).toISOString(),
    exercises: Object.entries(done).map(([id, d], index) => ({
      index,
      title: TEMPLATES[id].title,
      exercise_template_id: id,
      superset_id: null,
      pinned_notes: d.note ? [{ id: "n", content: d.note, created_at: ago(daysAgo) }] : [],
      sets: d.sets.map((s, i) => ({ index: i, type: "normal" as const, weight_kg: null, reps: null, ...s })),
    })),
    ...extra,
  };
}

function open(
  planned: Record<string, S[]>,
  workouts: HevyWorkout[],
  notes: Record<string, string> = {},
  countOtherGyms = false
) {
  const routine: HevyRoutine = {
    id: "r1",
    title: "Leg Day",
    folder_id: null,
    created_at: ago(90),
    updated_at: ago(30),
    exercises: Object.entries(planned).map(([id, sets], index) => ({
      index,
      title: TEMPLATES[id].title,
      exercise_template_id: id,
      rest_seconds: 90,
      superset_id: null,
      pinned_notes: notes[id] ? [{ id: "p", content: notes[id], created_at: ago(60) }] : [],
      sets: sets.map((s, i) => ({ index: i, type: "normal" as const, weight_kg: null, reps: null, ...s })),
    })),
  };
  const source = buildSources([routine], [])[0];
  const historyByTemplate = Object.fromEntries(
    Object.keys(planned).map((id) => [
      id,
      workouts.flatMap((w) =>
        w.exercises
          .filter((e) => e.exercise_template_id === id)
          .flatMap((e) =>
            e.sets.map((s) => ({
              workout_id: w.id,
              workout_title: w.title,
              workout_start_time: w.start_time,
              workout_end_time: w.end_time,
              exercise_template_id: id,
              weight_kg: s.weight_kg,
              reps: s.reps,
              distance_meters: null,
              duration_seconds: null,
              rpe: s.rpe ?? null,
              custom_metric: null,
              set_type: s.type,
            }))
          )
      ),
    ])
  );
  const cards = buildCards({
    source,
    historyByTemplate,
    templates: TEMPLATES,
    recentWorkouts: workouts,
    pinnedNotes: [],
    configs: {},
    countOtherGyms,
    unit: "kg",
    nowMs: NOW,
  });
  const briefing = buildBriefing({ source, cards, recentWorkouts: workouts, nowMs: NOW });
  return { cards, briefing, sets: cards.map((c) => c.plan.sets.map((s) => [s.weightKg, s.reps])) };
}

const tens = (weight_kg: number) => three({ weight_kg, reps: 10 });
const KNEE = "Sharp pain in the left knee, went lighter";

describe("the opening line", () => {
  const good = { curl: { sets: tens(60), note: "Seat on 4" } };
  const less = { curl: { sets: tens(55) } };
  const opening = (...workouts: HevyWorkout[]) =>
    open({ curl: tens(60) }, workouts).briefing.opening;

  it("says how last time went", () => {
    expect(opening(workout(4, good), workout(11, less))).toBe(
      "Strong session last time and no pain in your notes. Good to push on today."
    );
    expect(opening(workout(4, less), workout(11, good))).toContain("Last time was a tougher day, but no pain");
    expect(opening(workout(4, good), workout(11, good))).toContain("Steady session last time and");
    expect(opening(workout(4, good))).toContain("No pain in your notes from last time.");
  });

  it("does not mention notes to someone who never writes any", () => {
    const quiet = { curl: { sets: tens(60) } };
    expect(opening(workout(4, quiet), workout(11, less))).toBe(
      "Strong session last time. Good to push on today."
    );
    expect(opening(workout(4, quiet))).toBeNull();
  });

  it("puts pain first and never says there was none", () => {
    const line = opening(workout(4, { curl: { sets: tens(60), note: KNEE } }), workout(11, less));
    expect(line).toBe("You flagged your knee 4 days ago, so Seated Leg Curl does not go up today.");
  });

  it("does not cheer after a long break or without history", () => {
    expect(opening(workout(60, good), workout(67, less))).toContain("getting back into it");
    expect(opening()).toBeNull();
    expect(opening(workout(0, good), workout(7, less))).toContain("already did this one today");
  });
});

describe("pain in the notes", () => {
  const light = { curl: { sets: three({ weight_kg: 50, reps: 6 }), note: KNEE }, ext: { sets: tens(55) } };
  const before = { curl: { sets: tens(60) }, ext: { sets: tens(52.5) } };

  it("never sends the lifter back to the weight that hurt", () => {
    const { cards, sets } = open({ curl: tens(60) }, [workout(4, light), workout(14, before)]);
    expect(sets[0]).toEqual(Array(3).fill([50, 6]));
    expect(cards[0].last?.daysAgo).toBe(4);
    expect(cards[0].plan.action).toBe("repeat");
  });

  it("also holds other exercises for the same body part", () => {
    const { cards, briefing, sets } = open({ curl: tens(60), ext: tens(55) }, [
      workout(4, light),
      workout(14, before),
    ]);
    expect(sets[1]).toEqual(Array(3).fill([55, 10]));
    expect(cards[1].signal).toMatchObject({ kind: "area", area: "knee" });
    expect(briefing.careful).toEqual([
      `“${KNEE}”, 4 days ago on Seated Leg Curl. No increase there or on Leg Extension.`,
    ]);
    expect(noteFor(cards[1], "kg")).not.toContain("knee");
  });

  it("holds them even when the sore exercise is not in today's routine", () => {
    const { briefing } = open({ ext: tens(55), row: tens(40) }, [workout(4, { ...light, row: { sets: tens(40) } })]);
    expect(briefing.careful[0]).toContain("on Seated Leg Curl. No increase on Leg Extension.");
  });

  it("quotes a note once, even when Hevy translates the name in the workout", () => {
    const translated = workout(4, light);
    translated.exercises[0].title = "Uginanie nóg siedząc (maszyna)";
    const { briefing, cards } = open({ curl: tens(60), ext: tens(55) }, [translated, workout(14, before)]);
    expect(briefing.careful).toHaveLength(1);
    expect(cards[1].plan.why).toBe("Knee pain 4 days ago on Seated Leg Curl, so nothing goes up today.");
  });

  it("admits it when the sore exercise was cut short", () => {
    const { cards } = open({ curl: tens(60) }, [
      workout(4, { curl: { sets: [{ weight_kg: 50, reps: 6 }], note: KNEE } }),
    ]);
    expect(cards[0].plan.tag).toBe("No increase");
    expect(cards[0].plan.why).toContain("You did 1 of 3 sets last time");
    expect(noteFor(cards[0], "kg")).toBe("[LiftBrief] 50 kg × 6, 6, 6. No increase.");
  });

  it("lets go once an exercise was done again without a complaint", () => {
    const { cards } = open({ ext: tens(60) }, [
      workout(2, { ext: { sets: tens(60) } }),
      workout(4, light),
    ]);
    expect(cards[0].signal).toBeNull();
    expect(cards[0].plan.action).toBe("add_weight");
  });

  it("does not spread plain soreness to other lifts", () => {
    const { cards } = open({ curl: tens(60), ext: tens(55) }, [
      workout(4, { curl: { sets: tens(60), note: "Hamstrings and knees sore" }, ext: { sets: tens(55) } }),
    ]);
    expect(cards.map((c) => c.plan.action)).toEqual(["repeat", "add_weight"]);
  });

  it("reads the note on the whole workout too", () => {
    const { cards } = open({ ext: tens(55) }, [
      workout(4, { ext: { sets: tens(55) } }, { description: "Bolało mnie kolano" }),
    ]);
    expect(cards[0].signal).toMatchObject({ kind: "area", area: "knee", exerciseTitle: null });
  });

  it("points to a doctor for chest pain, and only then", () => {
    const at = (note: string) =>
      open({ row: tens(40) }, [workout(3, { row: { sets: tens(40), note } })]).briefing.seeDoctor;
    expect(at("Light chest pain in set 3")).toBe(true);
    expect(at("Lekki ból w klatce piersiowej")).toBe(true);
    expect(at("Elbow hurts")).toBe(false);
  });
});

describe("a weaker day is not another rep range", () => {
  it("builds on it instead of jumping back", () => {
    const { cards, sets } = open({ curl: tens(60) }, [
      workout(4, { curl: { sets: three({ weight_kg: 50, reps: 6 }) } }, { title: "Other Day", routine_id: null }),
      workout(14, { curl: { sets: tens(60) } }),
    ]);
    expect(cards[0].skipped).toBeNull();
    expect(sets[0]).toEqual([[50, 7], [50, 6], [50, 6]]);
  });
});

describe("other equipment", () => {
  const away = workout(7, {
    push: { sets: tens(45), note: "Different gym" },
    row: { sets: tens(40), note: "Different gym" },
  });
  const home = workout(14, { push: { sets: tens(36) }, row: { sets: tens(38) } });

  it("goes back to the usual machine after a note, and leaves free weights alone", () => {
    const { cards, briefing } = open({ push: tens(45), row: tens(40) }, [away, home]);
    expect(cards[0].last?.sets[0].weightKg).toBe(36);
    expect(cards[0].plan.why).toBe("Last time was at another gym. This builds on your usual 36 kg.");
    expect(cards[1].last?.sets[0].weightKg).toBe(40);
    expect(briefing.otherGym).toContain("Triceps Pushdown: last time does not match");
    expect(briefing.careful).toEqual([]);
  });

  it("counts that workout when the lifter says so", () => {
    const { cards, briefing } = open({ push: tens(45) }, [away, home], {}, true);
    expect(cards[0].plan.action).toBe("repeat");
    expect(cards[0].plan.why).toContain("Before that you did 36 kg × 10, 2 weeks ago.");
    expect(briefing.otherGym).toContain("but it counts");
  });

  const pushes = (weights: number[], reps = 10, note?: string) =>
    weights.map((w, i) =>
      workout(3 + i * 7, { push: { sets: three({ weight_kg: w, reps: i ? 10 : reps }), note: i ? undefined : note } })
    );
  const top = (...args: Parameters<typeof pushes>) => open({ push: tens(40) }, pushes(...args)).sets[0][0][0];

  it("spots a machine that suddenly loads far more", () => {
    expect(top([70, 40, 40])).toBe(42.5);
    // Back home: the trip in the middle changes nothing.
    expect(top([40, 70, 40, 37.5])).toBe(42.5);
    // Every other week away.
    expect(top([70, 40, 70, 40, 40])).toBe(42.5);
    expect(open({ push: tens(40) }, pushes([70, 40, 40]), {}, true).sets[0][0][0]).toBe(72.5);
  });

  it("does not mistake these for another machine", () => {
    expect(top([70, 70, 40, 40])).toBe(72.5); // Twice in a row: the new normal.
    expect(top([50, 40, 40])).toBeGreaterThan(50); // A good jump.
    expect(top([15, 10, 10])).toBeGreaterThanOrEqual(15); // Small stacks, big steps.
    expect(top([70, 40])).toBe(72.5); // Too little to compare with.
    const row = open({ row: tens(40) }, [70, 40, 40].map((w, i) => workout(3 + i * 7, { row: { sets: tens(w) } })));
    expect(row.sets[0][0][0]).toBeGreaterThan(70);
  });

  it("still hears about pain from the other gym", () => {
    const { cards, sets } = open({ push: tens(40) }, pushes([70, 40, 40], 10, "Elbow hurts"));
    expect(cards[0].signal).toMatchObject({ kind: "pain", area: "elbow", daysAgo: 3 });
    expect(sets[0][0]).toEqual([40, 10]);
  });
});

describe("the size of a jump", () => {
  const history = (id: string, weights: number[]) =>
    weights.map((w, i) => workout(3 + i * 7, { [id]: { sets: tens(w) } }));

  it("follows what the lifter did before", () => {
    const { sets } = open({ row: tens(34) }, history("row", [34, 30, 26]));
    expect(sets[0][0]).toEqual([38, 10]);
  });

  it("ignores the way back from a light week", () => {
    const { sets } = open({ push: tens(50) }, history("push", [50, 40, 50, 47.5]));
    expect(sets[0][0]).toEqual([52.5, 10]);
  });

  it("moves kettlebells to the next bell", () => {
    const { sets } = open({ bell: tens(16) }, history("bell", [16]));
    expect(sets[0][0]).toEqual([20, 10]);
  });

  it("does not ask for a dumbbell that is not on the rack", () => {
    const { sets } = open({ row: tens(26) }, history("row", [26]));
    expect(sets[0][0]).toEqual([28, 10]);
  });
});

describe("why, from the numbers alone", () => {
  const legs = { curl: tens(60), ext: tens(55), row: tens(40) };
  const done = (weight: number, extra: S = {}) => ({
    curl: { sets: three({ weight_kg: weight, reps: 9, ...extra }) },
    ext: { sets: three({ weight_kg: weight, reps: 9, ...extra }) },
    row: { sets: three({ weight_kg: weight, reps: 9, ...extra }) },
  });

  it("explains a long break, and does not praise the day before it", () => {
    const { briefing } = open(legs, [workout(35, done(60)), workout(42, done(55))]);
    expect(briefing.today).toBe("3 exercises get lighter.");
    expect(briefing.why).toEqual([
      "Your last workout was 5 weeks ago. Start lighter and build back up.",
    ]);
    expect(briefing.last).toBe("5 weeks ago, 58 min, 9 sets.");
  });

  it("names the exercise when only that one was away", () => {
    const { briefing } = open({ curl: tens(60), row: tens(40) }, [
      workout(3, { row: { sets: tens(40) } }),
      workout(35, { curl: { sets: tens(60) } }),
    ]);
    expect(briefing.why).toEqual([
      "Seated Leg Curl: last done 5 weeks ago. Start lighter and build back up.",
    ]);
  });

  it("says when nothing has moved", () => {
    const { briefing } = open(legs, [3, 10, 17].map((d) => workout(d, done(60))));
    expect(briefing.today).toBe("3 exercises get lighter.");
    expect(briefing.why).toEqual([
      "Every exercise: same weight and no extra reps for 3 workouts. Drop about 10% and build back up.",
    ]);
  });

  it("says when every rep was there but nothing was left", () => {
    const { briefing } = open({ curl: tens(60), row: tens(40) }, [
      workout(3, { curl: { sets: three({ weight_kg: 60, reps: 10, rpe: 10 }) }, row: { sets: tens(40) } }),
    ]);
    expect(briefing.today).toBe("1 exercise gets heavier, 1 stays the same.");
    expect(briefing.why).toEqual([
      "Seated Leg Curl: every rep done, but close to your limit (RPE 9.5 or more). Repeat it once before going up.",
    ]);
  });

  it("says when sets were missing", () => {
    const { briefing } = open({ curl: tens(60) }, [
      workout(3, { curl: { sets: [{ weight_kg: 60, reps: 10 }] } }),
    ]);
    expect(briefing.why).toEqual([
      "Seated Leg Curl: sets were missing last time. Finish them all before going up.",
    ]);
  });

  it("says when a routine is new, with and without numbers in it", () => {
    const { briefing } = open(legs, []);
    expect(briefing.today).toBe("3 exercises are new.");
    expect(briefing.why).toEqual([
      "Every exercise: no past sets in Hevy, so the numbers come from your routine.",
    ]);
    const empty = open({ curl: three({ reps: 10 }), row: tens(40) }, []);
    expect(empty.briefing.why).toEqual([
      "Dumbbell Row: no past sets in Hevy, so the numbers come from your routine.",
      "Seated Leg Curl: no past sets in Hevy. Pick a weight you could lift two more times than asked.",
    ]);
  });

  it("stays quiet when the plan just builds on last time", () => {
    const { briefing } = open({ row: tens(40) }, [workout(3, { row: { sets: tens(40) } })]);
    expect(briefing.why).toEqual([]);
  });

  it("does not explain twice what a note already explains", () => {
    const { briefing } = open({ curl: tens(60) }, [
      workout(3, { curl: { sets: [{ weight_kg: 50, reps: 6 }], note: KNEE } }),
    ]);
    expect(briefing.careful).toHaveLength(1);
    expect(briefing.why).toEqual([]);
  });
});

describe("briefing", () => {
  it("sums up the last time this routine was done", () => {
    const { briefing } = open({ ext: tens(60) }, [
      workout(7, { ext: { sets: tens(66) } }),
      workout(14, { ext: { sets: tens(60) } }),
    ]);
    expect(briefing.last).toBe(
      "7 days ago, 58 min, 3 sets. Better than the time before: Leg Extension."
    );
  });

  it("says what went down, and does not call a rep range change a step back", () => {
    const { briefing } = open({ curl: tens(60), ext: tens(60), push: tens(36) }, [
      workout(4, {
        curl: { sets: [{ weight_kg: 50, reps: 6 }] },
        ext: { sets: three({ weight_kg: 50, reps: 15 }) },
        push: { sets: tens(36) },
      }),
      workout(14, { curl: { sets: tens(60) }, ext: { sets: tens(60) }, push: { sets: tens(36) } }),
    ]);
    expect(briefing.last).toBe("4 days ago, 58 min, 7 sets. Weaker than the time before: Seated Leg Curl.");
  });

  it("does not repeat a duration nobody trained", () => {
    const { briefing } = open({ ext: tens(60) }, [
      workout(7, { ext: { sets: tens(60) } }, { end_time: ago(6) }),
    ]);
    expect(briefing.last).toBe("7 days ago, 3 sets.");
  });

  it("keeps the warm-up on top, wherever it is pinned", () => {
    const { briefing, cards } = open({ ext: tens(60), row: tens(40) }, [], {
      row: "Rozgrzewka: 2x10, 1x30",
      ext: "Improve the warm-up",
    });
    expect(briefing.warmup).toEqual(["2x10, 1x30"]);
    expect(cards.map((c) => c.setupNotes)).toEqual([["Improve the warm-up"], []]);
  });

  it("works on the sample account", () => {
    const a = getDemoAccount("routines");
    const source = buildSources(a.bootstrap.routines, [])[0];
    const cards = buildCards({
      source,
      historyByTemplate: a.historyByTemplate,
      templates: a.templates,
      recentWorkouts: a.bootstrap.recentWorkouts,
      pinnedNotes: a.bootstrap.pinnedNotes,
      configs: {},
      unit: "kg",
      nowMs: DEMO_NOW_MS,
    });
    const b = buildBriefing({ source, cards, recentWorkouts: a.bootstrap.recentWorkouts, nowMs: DEMO_NOW_MS });
    expect(b.careful).toHaveLength(1);
    expect(b.careful[0]).toContain("on Incline Bench Press. No increase there or on Lateral Raise.");
    expect(b.last).toContain("Every exercise was better than the time before.");
    expect(b.warmup).toHaveLength(1);
  });
});
