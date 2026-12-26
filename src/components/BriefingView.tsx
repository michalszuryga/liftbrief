import { ReactNode } from "react";
import { Briefing } from "@/lib/briefing";

function Row({ label, warn, children }: { label: string; warn?: boolean; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[5.25rem_minmax(0,1fr)] gap-x-3 border-t border-line py-2.5">
      <dt className={`font-bold ${warn ? "text-warn" : ""}`}>{label}</dt>
      <dd className="space-y-1.5">{children}</dd>
    </div>
  );
}

/** The minute before the first set: what goes up, what to watch, how it went. */
export function BriefingView({
  briefing,
  otherGyms,
}: {
  briefing: Briefing;
  /** Leave out for a read-only briefing. */
  otherGyms?: { ignored: boolean; onChange: (ignored: boolean) => void };
}) {
  const { opening, today, why, careful, seeDoctor, last, otherGym, warmup } = briefing;
  return (
    <section aria-label="Briefing" className="mt-4 mb-6">
      {opening && <p className="mb-2 text-lg leading-snug font-medium">{opening}</p>}
      <p className="text-lg leading-snug">{today}</p>
      {(careful.length > 0 || why.length > 0 || last || otherGym || warmup.length > 0) && (
        <dl className="mt-4 text-[15px] leading-snug">
          {careful.length > 0 && (
            <Row label="Careful" warn>
              {careful.map((line) => (
                <p key={line}>{line}</p>
              ))}
              {seeDoctor && (
                <p className="font-medium text-warn">
                  Chest pain while training is worth showing to a doctor before you push on.
                </p>
              )}
            </Row>
          )}
          {why.length > 0 && (
            <Row label="Why">
              {why.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </Row>
          )}
          {last && (
            <Row label="Last time">
              <p>{last}</p>
            </Row>
          )}
          {otherGym && (
            <Row label="Other gym">
              <p>{otherGym}</p>
              {otherGyms && (
                <label className="-mb-2 flex min-h-11 cursor-pointer items-center gap-3 font-medium">
                  <input
                    type="checkbox"
                    className="size-5 shrink-0 accent-[var(--ink)]"
                    checked={otherGyms.ignored}
                    onChange={(e) => otherGyms.onChange(e.target.checked)}
                  />
                  Ignore workouts at other gyms
                </label>
              )}
            </Row>
          )}
          {warmup.length > 0 && (
            <Row label="Warm-up">
              {warmup.map((note) => (
                <p key={note} className="whitespace-pre-line">
                  {note}
                </p>
              ))}
            </Row>
          )}
        </dl>
      )}
    </section>
  );
}
