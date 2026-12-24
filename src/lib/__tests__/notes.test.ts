import { describe, expect, it } from "vitest";
import { cleanNotes, mentionsPain } from "../notes";

describe("mentionsPain", () => {
  it.each([
    "Left shoulder felt tight on set 3",
    "sharp pain in the elbow",
    "Knees hurt",
    "slight elbow ache at the bottom",
    "Lower back is sore",
    "Dolor en el hombro",
    "Trochę boli bark",
  ])("flags %s", (note) => expect(mentionsPain(note)).toBe(true));

  it.each([
    "Keep core tight",
    "Reached 8 reps, felt great",
    "No pain today",
    "Pain free!",
    "Shoulder didn't hurt at all",
    "Don't skip the pause",
    "Seat height 4, elbows tucked",
    "Pinky on the rings",
    "Failed the last rep",
  ])("leaves %s alone", (note) => expect(mentionsPain(note)).toBe(false));
});

it("drops LiftBrief's own notes and duplicates", () => {
  expect(cleanNotes(["Seat 4", "seat 4 ", "[LiftBrief] 95 kg", null, ""])).toEqual(["Seat 4"]);
});
