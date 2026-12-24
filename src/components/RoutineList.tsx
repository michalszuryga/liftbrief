"use client";

import { useState } from "react";
import { SessionSource } from "@/lib/types";
import { formatDaysAgo } from "@/lib/units";

export interface RoutineChoice {
  source: SessionSource;
  lastDone: number | null;
}

/** Routines, the suggested one first. A search box appears when the list is long. */
export function RoutineList({
  choices,
  activeId,
  suggestedId,
  loadedIds,
  truncated,
  onPick,
}: {
  choices: RoutineChoice[];
  activeId: string | null;
  suggestedId: string | null;
  /** Loaded into Hevy and not changed there since. */
  loadedIds: string[];
  truncated: boolean;
  onPick: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = choices
    .filter(
      ({ source }) =>
        !q ||
        source.title.toLowerCase().includes(q) ||
        source.exercises.some((e) => e.title.toLowerCase().includes(q))
    )
    .sort(
      (a, b) =>
        Number(b.source.id === suggestedId) - Number(a.source.id === suggestedId) ||
        (a.lastDone ?? 9999) - (b.lastDone ?? 9999)
    );

  return (
    <div>
      {choices.length > 8 && (
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a routine or exercise"
          aria-label="Find a routine or exercise"
          className="mb-2 h-11 w-full rounded-lg border-[1.5px] border-line bg-surface px-3 text-base"
        />
      )}
      <ul>
        {shown.map(({ source, lastDone }) => {
          const active = source.id === activeId;
          return (
            <li key={source.id} className="border-t border-line first:border-t-0">
              <button
                type="button"
                aria-current={active ? "true" : undefined}
                onClick={() => onPick(source.id)}
                className="group w-full py-3 text-left"
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span
                    className={`underline-offset-4 group-hover:underline ${active ? "cast" : "font-medium"}`}
                  >
                    {source.title}
                  </span>
                  <span className="shrink-0 text-sm text-muted">
                    {loadedIds.includes(source.id)
                      ? "Loaded"
                      : source.id === suggestedId
                      ? "Up next"
                      : lastDone === null
                        ? ""
                        : formatDaysAgo(lastDone)}
                  </span>
                </span>
                <span className="mt-0.5 line-clamp-1 text-sm text-muted">
                  {source.exercises.map((e) => e.title).join(", ")}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && (
        <p className="py-3 text-sm text-muted">Nothing matches “{query}”.</p>
      )}
      {truncated && (
        <p className="pt-2 text-sm text-muted">
          Showing the first {choices.length} routines in your account.
        </p>
      )}
    </div>
  );
}
