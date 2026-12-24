import { describe, expect, it } from "vitest";
import { DEMO_ACCOUNTS, DEMO_NOW_MS, getDemoAccount } from "../demo-data";
import { buildCards, buildSources, suggestNext, summarize } from "../engine";
import { HevyWorkout } from "../types";
import { lbsToKg, toUnit } from "../units";
import { NOW, ago, kg, plan, reps, routineWith, session, three } from "./helpers";

const range = (start: number, end: number) => ({ rep_range: { start, end } });

describe("weight goes up", () => {
  it("after the top of the range on every set, and restarts at the bottom", () => {
    const { card } = plan({
      planned: three({ weight_kg: 90, ...range(6, 8) }),
      history: session(3, three({ weight_kg: 92.5, reps: 8 })),
    });
    expect(card.plan.action).toBe("add_weight");
    expect(kg(card)).toEqual([95, 95, 95]);
    expect(reps(card)).toEqual([6, 6, 6]);
    expect(card.plan.why).toBe(
      "You did 8 reps on every set, so add 2.5 kg. It is fine to drop to 6 reps."
    );
  });

  it("on a fixed 5x5 plan, instead of demanding 8-12 reps", () => {
    const { card } = plan({
      planned: three({ weight_kg: 100, reps: 5 }),
      history: session(3, three({ weight_kg: 100, reps: 5 })),
    });
    expect(kg(card)).toEqual([102.5, 102.5, 102.5]);
    expect(reps(card)).toEqual([5, 5, 5]);
  });

  it("only on the heaviest sets when lighter sets were logged as normal ones", () => {
    const { card } = plan({
      planned: three(range(6, 8)),
      history: session(3, [
        { weight_kg: 60, reps: 10 },
        { weight_kg: 80, reps: 8 },
        { weight_kg: 100, reps: 8 },
      ]),
    });
    expect(kg(card)).toEqual([60, 80, 102.5]);
    expect(card.plan.sets.map((s) => s.weightChanged)).toEqual([false, false, true]);
  });

  it("by a small step on light lifts", () => {
    const { card } = plan({
      planned: three(range(10, 12)),
      history: session(3, three({ weight_kg: 8, reps: 12 })),
    });
    expect(kg(card)).toEqual([9, 9, 9]);
  });

  it("but not at near-maximal effort", () => {
    const { card } = plan({
      planned: three(range(6, 8)),
      history: session(3, three({ weight_kg: 50, reps: 8, rpe: 10 })),
    });
    expect(card.plan.action).toBe("repeat");
    expect(kg(card)).toEqual([50, 50, 50]);
    expect(card.plan.why).toContain("RPE 10");
  });

  it("but not when most of the workout was skipped", () => {
    const { card } = plan({
      planned: three(range(8, 10)),
      history: session(3, [{ weight_kg: 60, reps: 10 }]),
    });
    expect(card.plan.action).toBe("repeat");
    expect(card.plan.why).toContain("1 of 3 sets");
  });

  it("means less help on assisted lifts", () => {
    const { card } = plan({
      planned: three(range(8, 10)),
      history: session(3, three({ weight_kg: 30, reps: 10 })),
      type: "bodyweight_assisted_reps",
    });
    expect(kg(card)).toEqual([27.5, 27.5, 27.5]);
    expect(card.plan.tag).toBe("2.5 kg less help");
  });
});

describe("one more rep", () => {
  it("lands on the weakest set and nowhere else", () => {
    const { card } = plan({
      planned: three({ weight_kg: 27.5, reps: 12 }),
      history: session(3, [
        { weight_kg: 27.5, reps: 12 },
        { weight_kg: 27.5, reps: 12 },
        { weight_kg: 27.5, reps: 11 },
      ]),
    });
    expect(reps(card)).toEqual([12, 12, 12]);
    expect(card.plan.sets.map((s) => s.repsChanged)).toEqual([false, false, true]);
    expect(card.plan.why).toContain("set 3 goes from 11 to 12");
  });

  it("keeps going on bodyweight exercises past the range", () => {
    const { card } = plan({
      planned: three(range(6, 8)),
      history: session(3, three({ reps: 9 })),
    });
    expect(card.kind).toBe("reps");
    expect(reps(card)).toEqual([10, 9, 9]);
  });
});

describe("holding back", () => {
  it("starts about 10% lighter after a long break instead of adding weight", () => {
    const { card } = plan({
      planned: [range(5, 8)],
      history: session(35, [{ weight_kg: 140, reps: 8 }]),
    });
    expect(card.plan.action).toBe("lighter");
    expect(kg(card)).toEqual([125]);
    expect(card.plan.why).toContain("5 weeks ago");
  });

  it("never asks for more reps than last time after a long break", () => {
    const { card } = plan({
      planned: three(range(8, 12)),
      history: session(35, three({ weight_kg: 90, reps: 10 })),
    });
    expect(kg(card)).toEqual([80, 80, 80]);
    expect(reps(card)).toEqual([10, 10, 10]);
  });

  it("allows for a long break when the rep range is new as well", () => {
    const at = (days: number) =>
      plan({
        planned: three(range(10, 12)),
        history: session(days, three({ weight_kg: 100, reps: 5 }), "Strength Day"),
      }).card;
    expect(at(3).plan.action).toBe("start");
    expect(at(60).plan.action).toBe("start");
    expect(kg(at(60))[0]!).toBeLessThan(kg(at(3))[0]!);
    expect(at(60).plan.why).toContain("ago");
  });

  it("backs off when three workouts brought nothing", () => {
    const stuck = three({ weight_kg: 100, reps: 6 });
    const { card } = plan({
      planned: three(range(6, 8)),
      history: [...session(3, stuck), ...session(8, stuck), ...session(13, stuck)],
    });
    expect(card.plan.action).toBe("lighter");
    expect(kg(card)).toEqual([90, 90, 90]);
  });

  it("does not call slow progress stuck", () => {
    const { card } = plan({
      planned: three(range(6, 8)),
      history: [
        ...session(3, three({ weight_kg: 100, reps: 7 })),
        ...session(8, three({ weight_kg: 100, reps: 6 })),
        ...session(13, three({ weight_kg: 100, reps: 6 })),
      ],
    });
    expect(card.plan.action).toBe("add_rep");
  });

  it("respects a pain note from the last session, but not an old one", () => {
    const withNote = (daysAgo: number): HevyWorkout[] => [
      {
        id: `w-Push Day-${daysAgo}`,
        title: "Push Day",
        routine_id: "r1",
        description: null,
        start_time: ago(daysAgo),
        end_time: ago(daysAgo),
        exercises: [
          {
            index: 0,
            title: "Bench",
            exercise_template_id: "t1",
            superset_id: null,
            pinned_notes: [{ id: "n", content: "Left shoulder felt tight", created_at: ago(daysAgo) }],
            sets: [],
          },
        ],
      },
    ];
    const at = (daysAgo: number) =>
      plan({
        planned: three(range(6, 8)),
        history: session(daysAgo, three({ weight_kg: 92.5, reps: 8 })),
        workouts: withNote(daysAgo),
      }).card;
    expect(at(3).plan.action).toBe("repeat");
    expect(kg(at(3))).toEqual([92.5, 92.5, 92.5]);
    expect(at(3).plan.why).toContain("Left shoulder felt tight");
    expect(at(25).plan.action).toBe("add_weight");
  });
});

describe("which past session counts", () => {
  const heavy = session(2, three({ weight_kg: 100, reps: 4 }), "Upper Heavy");
  const light = session(6, three({ weight_kg: 70, reps: 11 }), "Chest Volume");

  it("skips a newer session from another rep range", () => {
    const { card } = plan({ planned: three(range(10, 12)), history: [...heavy, ...light] });
    expect(card.last?.workoutTitle).toBe("Chest Volume");
    expect(card.skipped?.workoutTitle).toBe("Upper Heavy");
    expect(kg(card)).toEqual([70, 70, 70]);
  });

  it("uses a session from any other workout when the reps fit", () => {
    const { card } = plan({ planned: three(range(3, 5)), history: [...heavy, ...light] });
    expect(card.last?.workoutTitle).toBe("Upper Heavy");
    expect(card.lastIsElsewhere).toBe(true);
  });

  it("estimates a start weight when the rep range was never trained", () => {
    const { card } = plan({ planned: three(range(10, 12)), history: heavy });
    expect(card.plan.tag).toBe("New rep range");
    // e1RM 113 kg; 12 reps with two in reserve is about 77 kg, rounded down
    expect(kg(card)).toEqual([75, 75, 75]);
  });

  it("ignores warm-ups and drop sets, and sessions with nothing else", () => {
    const { card } = plan({
      planned: three(range(6, 8)),
      history: [
        ...session(1, [{ weight_kg: 40, reps: 10, type: "warmup" }]),
        ...session(4, [
          { weight_kg: 60, reps: 8, type: "warmup" },
          ...three({ weight_kg: 90, reps: 7 }),
          { weight_kg: 60, reps: 15, type: "dropset" },
        ]),
      ],
    });
    expect(card.last?.daysAgo).toBe(4);
    expect(card.last?.sets).toHaveLength(3);
  });
});

describe("things it must not touch or invent", () => {
  it("leaves cardio alone instead of adding 10 seconds", () => {
    const { card } = plan({
      planned: [{}],
      history: session(3, [{ duration_seconds: 1800, distance_meters: 5000 }]),
      title: "Treadmill",
    });
    expect(card.kind).toBe("reference");
    expect(card.plan.sets).toEqual([]);
  });

  it("never calls an exercise new when its history failed to load", () => {
    const { card } = plan({ planned: three({}), history: [], failed: true });
    expect(card.plan.action).toBe("unknown");
    expect(card.plan.sets).toEqual([]);
  });

  it("shows weights exactly as they were typed into Hevy", () => {
    expect(toUnit(61.25, "kg")).toBe(61.25);
    expect(toUnit(lbsToKg(37), "lbs")).toBe(37);
    expect(toUnit(61.23, "lbs")).toBe(135);
  });

  it("gives a second block of the same exercise its own past sets", () => {
    const routine = routineWith(three(range(6, 8)));
    routine.exercises.push({ ...routine.exercises[0], index: 1 });
    const source = buildSources([routine], [])[0];
    const cards = buildCards({
      source,
      historyByTemplate: {
        t1: session(3, [...three({ weight_kg: 100, reps: 6 }), ...three({ weight_kg: 80, reps: 7 })]),
      },
      templates: {},
      recentWorkouts: [],
      pinnedNotes: [],
      configs: {},
      unit: "kg",
      nowMs: NOW,
    });
    expect(kg(cards[0])[0]).toBe(100);
    expect(kg(cards[1])[0]).toBe(80);
    expect(cards[0].key).not.toBe(cards[1].key);
  });

  it("handles exercises without any sets and accounts without any data", () => {
    expect(() => plan({ planned: [], history: [] })).not.toThrow();
    expect(buildSources([], [])).toEqual([]);
    expect(suggestNext([], [])).toBeNull();
  });
});

describe("the lifter decides", () => {
  it("uses a custom rep range and step", () => {
    const { card } = plan({
      planned: three({ weight_kg: 60, reps: 10 }),
      history: session(3, three({ weight_kg: 60, reps: 10 })),
      configs: { "r1:t1": { range: { min: 8, max: 10 }, step: 5 } },
    });
    expect(kg(card)).toEqual([65, 65, 65]);
    expect(reps(card)).toEqual([8, 8, 8]);
  });

  it("uses today's own weight on the heavy sets only", () => {
    const { card } = plan({
      planned: three(range(6, 8)),
      history: session(3, [
        { weight_kg: 60, reps: 10 },
        { weight_kg: 100, reps: 8 },
        { weight_kg: 100, reps: 8 },
      ]),
      customWeight: 101,
    });
    expect(kg(card)).toEqual([60, 101, 101]);
    expect(card.plan.action).toBe("custom");
  });
});

describe("sample accounts", () => {
  const cardsFor = (id: "routines" | "pounds" | "none") => {
    const a = getDemoAccount(id);
    const sources = buildSources(a.bootstrap.routines, a.bootstrap.recentWorkouts);
    const next = suggestNext(sources, a.bootstrap.recentWorkouts)!;
    return {
      next,
      sources,
      cards: buildCards({
        source: sources.find((s) => s.id === next.id)!,
        historyByTemplate: a.historyByTemplate,
        templates: a.templates,
        recentWorkouts: a.bootstrap.recentWorkouts,
        pinnedNotes: a.bootstrap.pinnedNotes,
        configs: {},
        unit: a.bootstrap.user.weight_unit,
        nowMs: DEMO_NOW_MS,
      }),
    };
  };

  it("open on the routine that comes next in the split", () => {
    const { next, cards } = cardsFor("routines");
    expect(next.id).toBe("push-a");
    expect(next.why).toContain("after Upper B");
    expect(cards.map((c) => c.plan.action)).toEqual([
      "add_weight",
      "add_rep",
      "repeat",
      "repeat",
      "add_rep",
    ]);
    expect(cards[1].skipped?.workoutTitle).toBe("Upper B");
    expect(summarize(cards)).toBe(
      "1 exercise gets heavier, 2 get an extra rep, 2 stay the same."
    );
  });

  it("cover pounds, a stalled lift, assisted and timed sets", () => {
    const { cards } = cardsFor("pounds");
    expect(cards.map((c) => c.plan.action)).toEqual([
      "add_weight",
      "lighter",
      "add_rep",
      "add_weight",
      "add_weight",
      "add_time",
    ]);
    expect(toUnit(cards[0].plan.sets[0].weightKg!, "lbs")).toBe(190);
    expect(toUnit(cards[3].plan.sets[0].weightKg!, "lbs")).toBe(35);
  });

  it("work without routines", () => {
    const { sources } = cardsFor("none");
    expect(sources.every((s) => s.kind === "workout")).toBe(true);
    expect(DEMO_ACCOUNTS).toHaveLength(3);
  });
});

describe("what a careful lifter would object to", () => {
  const eights = (weight_kg: number, rpe?: number) => three({ weight_kg, reps: 8, ...(rpe ? { rpe } : {}) });

  it("repeats a near-limit weight once, not forever", () => {
    const once = plan({ planned: eights(50), history: [...session(2, eights(50, 10)), ...session(9, eights(47.5, 9))] });
    expect(once.card.plan.reason).toBe("near_limit");
    const twice = plan({ planned: eights(50), history: [...session(2, eights(50, 10)), ...session(9, eights(50, 10))] });
    expect(kg(twice.card)).toEqual([52.5, 52.5, 52.5]);
  });

  it("starts lighter the longer the break was", () => {
    const after = (days: number) => plan({ planned: eights(100), history: session(days, eights(100)) }).card;
    expect([30, 100, 240].map((d) => kg(after(d))[0])).toEqual([90, 80, 70]);
    expect(after(240).plan.tag).toBe("About 30% lighter");
  });

  it("does not keep the old weight when the routine moved from 5 to 12 reps", () => {
    const { card } = plan({ planned: three({ reps: 12 }), history: session(4, three({ weight_kg: 120, reps: 5 })) });
    expect(card.plan.reason).toBe("new_range");
    expect(kg(card)[0]).toBeLessThan(100);
    expect(reps(card)).toEqual([12, 12, 12]);
  });

  it("still counts a workout that only fell short of the goal", () => {
    const { card } = plan({ planned: three({ reps: 12 }), history: session(4, three({ weight_kg: 60, reps: 8 })) });
    expect(card.plan.action).toBe("add_rep");
  });

  it("does not claim fewer reps than were done", () => {
    const { card } = plan({ planned: eights(60), history: session(4, three({ weight_kg: 60, reps: 11 })) });
    expect(card.plan.why).toBe("You did 8 reps or more on every set, so add 2.5 kg.");
  });

  it("adds a plate to a weighted pull up, not one kilo", () => {
    const sets = three({ weight_kg: 10, reps: 6 });
    const { card } = plan({ planned: sets, history: session(4, sets), type: "bodyweight_reps" });
    expect(kg(card)).toEqual([12.5, 12.5, 12.5]);
  });
});
