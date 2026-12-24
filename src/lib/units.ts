import { DistanceUnit, WeightUnit } from "./types";

const KG_TO_LBS = 2.20462262185;

export function kgToLbs(kg: number): number {
  return kg * KG_TO_LBS;
}

export function lbsToKg(lbs: number): number {
  return lbs / KG_TO_LBS;
}

function trim(value: number, decimals: number): number {
  return Number(value.toFixed(decimals));
}

/**
 * The number the lifter typed into Hevy, in their own unit.
 * Hevy stores kilograms, so 135 lbs comes back as 61.23 kg: snap to the nearest
 * half pound when we are within conversion noise, otherwise keep the real value.
 */
export function toUnit(weightKg: number, unit: WeightUnit): number {
  if (unit === "kg") return trim(weightKg, 2);
  const lbs = kgToLbs(weightKg);
  const half = Math.round(lbs * 2) / 2;
  return Math.abs(lbs - half) <= 0.06 ? half : trim(lbs, 1);
}

export function fromUnit(value: number, unit: WeightUnit): number {
  return unit === "lbs" ? trim(lbsToKg(value), 5) : trim(value, 3);
}

export function sameWeight(
  a: number | null,
  b: number | null,
  unit: WeightUnit
): boolean {
  if (!a || !b) return !a && !b;
  return toUnit(a, unit) === toUnit(b, unit);
}

/** Round down to a multiple of `increment`, tolerating float noise. */
export function floorTo(value: number, increment: number): number {
  return trim(Math.floor(value / increment + 1e-6) * increment, 2);
}

/** Smallest jump most gyms can load: light lifts get a smaller one. */
export function defaultStep(topWeight: number, unit: WeightUnit): number {
  if (unit === "lbs") return topWeight <= 25 ? 2.5 : 5;
  return topWeight <= 12 ? 1 : 2.5;
}

export const STEP_OPTIONS: Record<WeightUnit, number[]> = {
  kg: [0.5, 1, 1.25, 2, 2.5, 4, 5, 10],
  lbs: [1, 2.5, 5, 10, 20],
};

export function formatNumber(value: number): string {
  return String(trim(value, 2));
}

export function formatWeight(weightKg: number, unit: WeightUnit): string {
  return `${formatNumber(toUnit(weightKg, unit))} ${unit}`;
}

export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  if (total < 60) return `${total} s`;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return m === 0 ? `${h} h` : `${h} h ${m} min`;
  return s === 0 ? `${m} min` : `${m} min ${s} s`;
}

export function formatDistance(meters: number, unit: DistanceUnit): string {
  if (unit === "miles") {
    const miles = meters / 1609.344;
    return miles < 0.2
      ? `${Math.round(meters * 1.09361)} yd`
      : `${trim(miles, 2)} mi`;
  }
  return meters < 1000 ? `${Math.round(meters)} m` : `${trim(meters / 1000, 2)} km`;
}

export function formatDaysAgo(days: number): string {
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}

/** Whole calendar days between two moments, in the viewer's time zone. */
export function calendarDaysBetween(fromMs: number, toMs: number): number {
  const a = new Date(fromMs);
  const b = new Date(toMs);
  const dayA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const dayB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.max(0, Math.round((dayB - dayA) / 86_400_000));
}
