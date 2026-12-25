import { describe, expect, it } from "vitest";
import {
  cleanNotes,
  isWarmupNote,
  mentionsChestPain,
  mentionsOtherGym,
  mentionsPain,
  painArea,
} from "../notes";

describe("mentionsPain", () => {
  it.each([
    "Left shoulder felt tight on set 3",
    "sharp pain in the elbow",
    "Knees hurt",
    "slight elbow ache at the bottom",
    "Lower back is sore",
    "Dolor en el hombro",
    "Trochę boli bark",
    "Ból łokcia przy opuszczaniu",
    "Bolały mnie plecy",
  ])("flags %s", (note) => expect(mentionsPain(note)).toBe(true));

  it.each([
    "Keep core tight",
    "Reached 8 reps, felt great",
    "No pain today",
    "Pain free!",
    "No right knee pain today",
    "Shoulder didn't hurt at all",
    "Don't skip the pause",
    "Seat height 4, elbows tucked",
    "Pinky on the rings",
    "Failed the last rep",
    "Nic nie bolało, bez bólu",
  ])("leaves %s alone", (note) => expect(mentionsPain(note)).toBe(false));
});

describe("painArea", () => {
  it.each([
    ["Kneecap hurts going down", "knee"],
    ["Kłucie w kolanie", "knee"],
    ["Lower back hurts", "lower back"],
    ["Bolało w krzyżu", "lower back"],
    ["Elbow pain on the way down", "elbow"],
    ["Dolor en el hombro", "shoulder"],
    ["Pec pain at the bottom", "chest"],
  ])("%s", (note, area) => expect(painArea(note)).toBe(area));

  it.each(["Knees out, chest up", "Chest sore from Monday", "Right shoulder felt tight", "It hurts"])(
    "nothing for: %s",
    (note) => expect(painArea(note)).toBeNull()
  );
});

it("tells chest pain from a sore chest", () => {
  expect(mentionsChestPain("Slight chest pain on set 3")).toBe(true);
  expect(mentionsChestPain("Ból w klatce piersiowej")).toBe(true);
  expect(mentionsChestPain("Chest sore, no pain")).toBe(false);
  expect(mentionsChestPain("No chest pain this time")).toBe(false);
});

it("spots other equipment", () => {
  for (const n of ["Different gym", "hotel gym, light", "Inna siłownia", "wyjazdowa siłownia", "nowa maszyna"]) {
    expect(mentionsOtherGym(n), n).toBe(true);
  }
  for (const n of ["Machine seat 4", "Gym was full", "Another rep next time"]) {
    expect(mentionsOtherGym(n), n).toBe(false);
  }
});

it("spots a warm-up note by how it starts", () => {
  expect(isWarmupNote("Warm-up: bike 5 min")).toBe(true);
  expect(isWarmupNote("Rozgrzewka 2x10")).toBe(true);
  expect(isWarmupNote("Better warm-up next time")).toBe(false);
});

it("drops LiftBrief's own notes and duplicates", () => {
  expect(cleanNotes(["Seat 4", "seat 4 ", "[LiftBrief] 95 kg", null, ""])).toEqual(["Seat 4"]);
});

it("tells a sore chest muscle from chest pain", () => {
  for (const note of [
    "Lekki ból w klatce piersiowej między klatą a pachą",
    "Slight chest pain near the armpit",
    "Ból w klatce piersiowej, mięsień",
  ]) {
    expect(mentionsPain(note)).toBe(true);
    expect(mentionsChestPain(note)).toBe(false);
  }
  for (const note of [
    "Chest pain on the last set",
    "Ból w klatce piersiowej",
    "Ból w klatce piersiowej, promieniuje do pachy",
    "Chest pain near the armpit and short of breath",
  ]) {
    expect(mentionsChestPain(note)).toBe(true);
  }
});
