import { WeightUnit } from "@/lib/types";
import { formatNumber, toUnit } from "@/lib/units";

interface Plate {
  value: number;
  color: string;
  /** Height and thickness in drawing units, roughly to scale. */
  h: number;
  w: number;
}

/** Competition colours for kilograms, the common bumper colours for pounds. */
const SETS: Record<WeightUnit, { bar: number; plates: Plate[] }> = {
  kg: {
    bar: 20,
    plates: [
      { value: 25, color: "#c8102e", h: 44, w: 11 },
      { value: 20, color: "#1f5fbf", h: 44, w: 10 },
      { value: 15, color: "#f2b705", h: 44, w: 8 },
      { value: 10, color: "#1e8a4c", h: 44, w: 6 },
      { value: 5, color: "#ffffff", h: 26, w: 6 },
      { value: 2.5, color: "#c8102e", h: 21, w: 5 },
      { value: 1.25, color: "#aeb7bd", h: 17, w: 4 },
    ],
  },
  lbs: {
    bar: 45,
    plates: [
      { value: 45, color: "#1f5fbf", h: 44, w: 11 },
      { value: 35, color: "#f2b705", h: 44, w: 9 },
      { value: 25, color: "#1e8a4c", h: 44, w: 7 },
      { value: 10, color: "#ffffff", h: 28, w: 6 },
      { value: 5, color: "#c8102e", h: 22, w: 5 },
      { value: 2.5, color: "#aeb7bd", h: 17, w: 4 },
    ],
  },
};

/** Plates for one side of the bar, or null when they cannot make the weight. */
export function platesPerSide(weight: number, unit: WeightUnit): Plate[] | null {
  const { bar, plates } = SETS[unit];
  let left = (weight - bar) / 2;
  if (left <= 0) return null;
  const out: Plate[] = [];
  for (const plate of plates) {
    while (left >= plate.value - 0.001 && out.length < 12) {
      out.push(plate);
      left -= plate.value;
    }
  }
  return left < 0.01 ? out : null;
}

export function Plates({ weightKg, unit }: { weightKg: number; unit: WeightUnit }) {
  const plates = platesPerSide(toUnit(weightKg, unit), unit);
  if (!plates) return null;
  const xs = plates.map(
    (_, i) => 22 + plates.slice(0, i).reduce((sum, p) => sum + p.w + 1.5, 0)
  );
  const end = xs[xs.length - 1] + plates[plates.length - 1].w;
  const width = Math.max(end + 16, 72);

  return (
    <div className="flex items-center gap-3">
      <svg
        viewBox={`0 0 ${width} 48`}
        width={width}
        height={48}
        aria-hidden
        className="shrink-0"
      >
        <rect x="0" y="22" width="18" height="4" fill="var(--steel)" />
        <rect x="17" y="17" width="4" height="14" rx="1" fill="var(--steel)" />
        <rect x="21" y="20.5" width={width - 21} height="7" rx="1.5" fill="var(--steel)" />
        {plates.map((p, i) => (
          <rect
            key={i}
            x={xs[i]}
            y={24 - p.h / 2}
            width={p.w}
            height={p.h}
            rx="1.5"
            fill={p.color}
            stroke="rgb(20 24 27 / 0.45)"
            strokeWidth="0.75"
          />
        ))}
      </svg>
      <p className="text-sm text-muted">
        Each side: {plates.map((p) => formatNumber(p.value)).join(" + ")}
        <span className="block text-xs">
          on a {SETS[unit].bar} {unit === "lbs" ? "lb" : unit} bar
        </span>
      </p>
    </div>
  );
}
