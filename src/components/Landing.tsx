"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { buildBriefing } from "@/lib/briefing";
import { DEMO_NOW_MS, getDemoAccount } from "@/lib/demo-data";
import { buildCards, buildSources } from "@/lib/engine";
import { BriefingView } from "./BriefingView";
import { ExerciseCard } from "./ExerciseCard";

/** The real briefing and card with sample data, so the page cannot promise more than the app does. */
function useSample() {
  return useMemo(() => {
    const demo = getDemoAccount("routines");
    const { recentWorkouts, pinnedNotes } = demo.bootstrap;
    const source = buildSources(demo.bootstrap.routines, [])[0];
    const cards = buildCards({
      source,
      historyByTemplate: demo.historyByTemplate,
      templates: demo.templates,
      recentWorkouts,
      pinnedNotes,
      configs: {},
      unit: "kg",
      nowMs: DEMO_NOW_MS,
    });
    const briefing = buildBriefing({ source, cards, recentWorkouts, nowMs: DEMO_NOW_MS });
    return { title: source.title, card: cards[0], briefing: { ...briefing, warmup: [] } };
  }, []);
}

export function Landing({
  loading,
  canConnect,
  error,
  onDemo,
  onRetry,
}: {
  loading: boolean;
  canConnect: boolean;
  error: string | null;
  onDemo: () => void;
  /** Set while the lifter is still connected and only the loading failed. */
  onRetry: (() => void) | null;
}) {
  const { title, card, briefing } = useSample();

  if (loading) {
    return (
      <main className="flex min-h-dvh items-center justify-center gap-3 px-5 text-muted">
        <Loader2 className="size-5 animate-spin" aria-hidden />
        <p role="status">Reading your Hevy workouts</p>
      </main>
    );
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-5xl flex-col px-5 lg:px-8">
      <header className="flex items-center justify-between py-5">
        <span className="cast text-lg">LiftBrief</span>
        <Link href="/privacy" className="link text-sm">
          Privacy
        </Link>
      </header>

      <main className="grid flex-1 items-center gap-10 pt-6 pb-12 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
        <div>
          {error && (
            <p role="alert" className="mb-6 font-medium text-warn">
              {error}
            </p>
          )}
          <h1 className="cast text-[2.15rem] leading-[1.06] text-balance sm:text-5xl lg:text-[3.4rem]">
            Know when to add weight, and when to hold back
          </h1>
          <p className="mt-5 max-w-[34rem] text-lg leading-relaxed text-muted">
            LiftBrief helps you progress on the Hevy routines you already run. Every exercise
            gets its next step: 2.5 kg more, one more rep, or no increase when your notes say
            something hurts. Read the short briefing before you train, then load it in one tap.
          </p>

          <div className="mt-7 flex flex-col gap-3 sm:flex-row">
            {onRetry ? (
              <button type="button" onClick={onRetry} className="btn btn-solid">
                Try again
              </button>
            ) : (
              canConnect && (
                <a href="/api/auth/login" className="btn btn-solid">
                  Connect with Hevy
                </a>
              )
            )}
            <button
              type="button"
              onClick={onDemo}
              className={`btn ${canConnect || onRetry ? "btn-line" : "btn-solid"}`}
            >
              Try it with sample data
            </button>
          </div>
          <p className="mt-5 max-w-[34rem] text-sm leading-relaxed text-muted">
            LiftBrief asks to read your workouts, exercises and units, and to edit
            routines. It changes a routine only when you tap Load, and you can undo it.
            Free, no extra account.
          </p>
        </div>

        <div className="rounded-xl bg-surface px-5">
          <p className="pt-5 text-sm text-muted">Sample briefing</p>
          <p className="cast mt-1 text-xl">{title}</p>
          <BriefingView briefing={briefing} />
          <ExerciseCard card={card} unit="kg" distanceUnit="kilometers" />
        </div>
      </main>

      <section className="max-w-[40rem] border-t border-line py-10">
        <h2 className="cast text-xl">Why I built it</h2>
        <p className="mt-3 leading-relaxed text-muted">
          I log every workout in Hevy, and before each one I ask a separate AI app for a
          pre-workout briefing. It helps, but it lives outside my training log and I have to
          ask every time. LiftBrief writes that briefing straight from your Hevy sets and
          notes, with fixed rules you can check.
        </p>
      </section>

      <footer className="border-t border-line py-5 text-sm text-muted">
        Built with the Hevy API. An independent companion app, not affiliated with or
        endorsed by Hevy.
      </footer>
    </div>
  );
}
