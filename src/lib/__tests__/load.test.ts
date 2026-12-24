import { describe, expect, it } from "vitest";
import {
  RoutineMismatchError,
  applyLocally,
  describeSets,
  editFor,
  noteFor,
  parseEdits,
  sameRoutine,
  toPutBody,
  undoFor,
} from "../load";
import { DEMO_ACCOUNTS, DEMO_NOW_MS } from "../demo-data";
import { buildCards, buildSources } from "../engine";
import { HevyRoutine } from "../types";
import { ago, plan, session, three } from "./helpers";

const up = () => {
  const result = plan({
    planned: [
      { type: "warmup", weight_kg: 60, reps: 8 },
      ...three({ weight_kg: 90, reps: 8 }),
      { type: "dropset", weight_kg: 60, reps: 12 },
    ],
    history: session(3, three({ weight_kg: 92.5, reps: 8 })),
  });
  result.routine.exercises[0].superset_id = 2;
  result.routine.exercises[0].pinned_notes = [
    { id: "a", content: "Rack pin 3", created_at: ago(30) },
  ];
  return result;
};

describe("loading a plan into a routine", () => {
  it("changes working sets only and keeps everything else", () => {
    const { card, routine } = up();
    const edit = editFor(card, routine, "kg", true)!;
    const ex = toPutBody(routine, [edit]).routine.exercises[0];
    expect(ex.sets.map((s) => s.weight_kg)).toEqual([60, 95, 95, 95, 60]);
    expect(ex.sets.map((s) => s.type)).toEqual(["warmup", "normal", "normal", "normal", "dropset"]);
    expect(ex.superset_id).toBe(2);
    expect(ex.rest_seconds).toBe(120);
    expect(ex.pinned_notes.map((n) => n.content)).toEqual([
      "Rack pin 3",
      "[LiftBrief] 95 kg × 8, 8, 8. You did 8 reps on every set, so add 2.5 kg.",
    ]);
    expect(toPutBody(routine, [edit]).routine.folder_id).toBe(7);
  });

  it("leaves a rep range as the lifter set it", () => {
    const { card, routine } = plan({
      planned: three({ weight_kg: 90, reps: 8, rep_range: { start: 6, end: 8 } }),
      history: session(3, three({ weight_kg: 92.5, reps: 8 })),
    });
    const edit = editFor(card, routine, "kg", false)!;
    expect(edit.sets[0]).toEqual({ setIndex: 0, weight_kg: 95 });
    const set = toPutBody(routine, [edit]).routine.exercises[0].sets[0];
    expect(set.rep_range).toEqual({ start: 6, end: 8 });
    expect(set.reps).toBe(8);
  });

  it("has nothing left to do after loading, and replaces its own note", () => {
    const { card, routine } = up();
    const loaded = applyLocally(routine, [editFor(card, routine, "kg", true)!], ago(0));
    const again = toPutBody(loaded, [
      { position: 0, templateId: "t1", sets: [], note: "[LiftBrief] new" },
    ]);
    expect(again.routine.exercises[0].pinned_notes.map((n) => n.content)).toEqual([
      "Rack pin 3",
      "[LiftBrief] new",
    ]);
  });

  it("undoes back to the exact original", () => {
    const { card, routine } = up();
    const edits = [editFor(card, routine, "kg", true)!];
    const loaded = applyLocally(routine, edits, ago(0));
    const restored = applyLocally(loaded, undoFor(routine, edits), ago(0));
    expect(toPutBody(restored, [])).toEqual(toPutBody(routine, []));
  });

  it("refuses when the routine no longer matches", () => {
    const { routine } = up();
    const edit = { position: 0, templateId: "other", sets: [] };
    expect(() => toPutBody(routine, [edit])).toThrow(RoutineMismatchError);
    expect(() =>
      toPutBody(routine, [{ position: 0, templateId: "t1", sets: [{ setIndex: 9 }] }])
    ).toThrow(RoutineMismatchError);
  });

  it("notices when Hevy lost something on the way", () => {
    const { card, routine } = up();
    const edits = [editFor(card, routine, "kg", true)!];
    const sent = toPutBody(routine, edits);
    const good = applyLocally(routine, edits, ago(0));
    expect(sameRoutine(sent, good)).toBe(true);
    const broken = structuredClone(good);
    broken.exercises[0].superset_id = null;
    expect(sameRoutine(sent, broken)).toBe(false);
  });

  it("leaves an exercise alone when the routine already says it", () => {
    const pain = {
      kind: "pain" as const, note: "Knee hurts", exerciseTitle: "Bench", area: "knee" as const, daysAgo: 3,
    };
    const { card, routine } = plan({
      planned: three({ weight_kg: 90, reps: 8 }),
      history: session(3, three({ weight_kg: 90, reps: 8, rpe: 10 })),
    });
    expect(card.plan.action).toBe("repeat");
    expect(editFor({ ...card, signal: pain }, routine, "kg", true)).toBeNull();

    // A note from last week would now be wrong, so it goes.
    routine.exercises[0].pinned_notes = [
      { id: "l", content: "[LiftBrief] 85 kg × 8, 8, 8. Old.", created_at: ago(7) },
    ];
    expect(editFor(card, routine, "kg", true)).toEqual({
      position: 0, templateId: "t1", sets: [], note: null,
    });
  });

  it("stays quiet right after loading", () => {
    const { card, routine } = up();
    const loaded = applyLocally(routine, [editFor(card, routine, "kg", true)!], ago(0));
    const now = { ...card, plannedSets: card.plannedSets.map((p) => ({ ...p, weightKg: 95 })) };
    expect(editFor(now, loaded, "kg", true)).toBeNull();
  });

  it("does nothing without past sets", () => {
    const { card, routine } = plan({ planned: three({ weight_kg: 50, reps: 10 }), history: [] });
    expect(editFor(card, routine, "kg", true)).toBeNull();
  });

  it("keeps pain notes out of the routine, which can be shared", () => {
    const { card } = up();
    const text = noteFor({ ...card, signal: { kind: "pain", note: "Shoulder hurts", exerciseTitle: "Bench", area: "shoulder", daysAgo: 2 } }, "kg");
    expect(text).not.toContain("Shoulder");
  });
});

// Undo is offered once nothing is left to load, so planning again on top of a
// loaded routine must not find new changes.
describe("loading is finished after one go", () => {
  const routines = DEMO_ACCOUNTS.flatMap((account) =>
    account.bootstrap.routines.flatMap((routine) =>
      [true, false].map((ranges) => ({ account, routine, ranges }))
    )
  );

  it.each(routines)("$routine.title, rep ranges: $ranges", ({ account, routine, ranges }) => {
    const { bootstrap, historyByTemplate, templates } = account;
    const unit = bootstrap.user.weight_unit;
    const editsFor = (r: HevyRoutine) =>
      buildCards({
        source: buildSources([r], [])[0],
        historyByTemplate,
        templates,
        recentWorkouts: bootstrap.recentWorkouts,
        pinnedNotes: bootstrap.pinnedNotes,
        configs: {},
        unit,
        nowMs: DEMO_NOW_MS,
      }).flatMap((card) => editFor(card, r, unit, true) ?? []);

    const start = structuredClone(routine);
    if (!ranges) start.exercises.forEach((e) => e.sets.forEach((s) => (s.rep_range = null)));
    const loaded = applyLocally(start, editsFor(start), ago(0));
    expect(editsFor(loaded)).toEqual([]);
  });

  it("also when the reason changes with the routine", () => {
    const tens = three({ reps: 10 });
    const first = plan({ planned: tens, history: session(4, tens), type: "reps_only" });
    const loaded = applyLocally(
      first.routine,
      [editFor(first.card, first.routine, "kg", true)!],
      ago(0)
    );
    const again = plan({
      planned: loaded.exercises[0].sets.map((s) => ({ reps: s.reps })),
      history: session(4, tens),
      type: "reps_only",
    });
    expect(again.card.plan.why).not.toBe(first.card.plan.why);
    expect(editFor(again.card, loaded, "kg", true)).toBeNull();
  });
});

describe("request checks", () => {
  it("rejects notes without our prefix and impossible numbers", () => {
    const ok = { position: 0, templateId: "t1", sets: [{ setIndex: 0, weight_kg: 95 }] };
    expect(parseEdits([ok])).toEqual([ok]);
    expect(() => parseEdits([{ ...ok, note: "hello" }])).toThrow();
    expect(() => parseEdits([{ ...ok, sets: [{ setIndex: 0, weight_kg: -5 }] }])).toThrow();
    expect(() => parseEdits([{ ...ok, sets: [{ setIndex: 0, weight_kg: NaN }] }])).toThrow();
    expect(() => parseEdits([])).toThrow();
  });
});

it("describes sets in plain text", () => {
  const s = (weightKg: number | null, reps: number | null, durationSeconds: number | null = null) => ({
    weightKg,
    reps,
    durationSeconds,
  });
  expect(describeSets([s(95, 6), s(95, 6)], "kg")).toBe("95 kg × 6, 6");
  expect(describeSets([s(60, 10), s(80, 8)], "kg")).toBe("60 kg × 10, 80 kg × 8");
  expect(describeSets([s(null, 9), s(null, 8)], "kg")).toBe("9, 8 reps");
  expect(describeSets([s(null, null, 50)], "kg")).toBe("50 s");
});
