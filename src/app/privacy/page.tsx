import type { Metadata } from "next";
import Link from "next/link";
import { ReactNode } from "react";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What LiftBrief reads from Hevy, what it changes, and what it keeps.",
};

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line py-6">
      <h2 className="cast text-xl">{title}</h2>
      <div className="mt-2 space-y-3 leading-relaxed">{children}</div>
    </section>
  );
}

const contact = process.env.NEXT_PUBLIC_CONTACT_URL;

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 pt-5 pb-16">
      <Link href="/" className="cast text-lg">
        LiftBrief
      </Link>
      <h1 className="cast mt-10 text-4xl leading-tight">Privacy</h1>
      <p className="mt-4 mb-8 text-lg leading-relaxed text-muted">
        LiftBrief has no database. It reads your training from Hevy when you open it, does
        the maths, and forgets it when you close the page.
      </p>

      <Section title="What it reads from Hevy">
        <ul className="list-disc space-y-1 pl-5">
          <li>Your recent workouts and past sets, to work out today&apos;s numbers.</li>
          <li>Your routines, to know what you plan to train.</li>
          <li>Exercise details and pinned notes, to pick weight steps and show your cues.</li>
          <li>Your username and your units (kg or lbs, km or miles).</li>
        </ul>
        <p>
          It does not ask for body measurements, photos, followers or anything about other
          people.
        </p>
      </Section>

      <Section title="What it changes in Hevy">
        <p>
          Nothing, until you tap Load or Save. Then it updates the one routine you are
          looking at, or adds one new routine. You see the list of changes first, and you
          can undo a load.
        </p>
      </Section>

      <Section title="What it keeps, and where">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            An encrypted cookie in your browser that keeps you connected to Hevy. Scripts on
            the page cannot read it. It expires after about 30 days without use.
          </li>
          <li>
            Your own adjustments and the last undo, in this browser&apos;s storage. They are
            not sent to us, except when an undo is sent on to Hevy.
          </li>
        </ul>
        <p>
          Workout data passes through our server on its way from Hevy to your browser. We do
          not store it, and we do not write it to logs. Our hosting provider keeps ordinary
          technical logs, such as the time and address of a request.
        </p>
      </Section>

      <Section title="Who else gets it">
        <p>
          Nobody. There are no ads, no analytics and no AI service behind the suggestions.
          They come from fixed rules. If you tap Copy, the text goes to your clipboard and
          you decide where to paste it.
        </p>
      </Section>

      <Section title="How to stop">
        <p>
          Tap Disconnect in LiftBrief to delete the cookie and the saved adjustments. To
          withdraw access on Hevy&apos;s side too, remove LiftBrief from the connected apps in
          your Hevy settings. Routines you loaded stay in Hevy, because they are yours.
        </p>
      </Section>

      <Section title="Not medical advice">
        <p>
          The suggestions are arithmetic on your training log. If something hurts, stop and
          ask a professional.
        </p>
      </Section>

      <p className="border-t border-line pt-6 text-sm leading-relaxed text-muted">
        LiftBrief is an independent companion app built with the Hevy API. It is not
        affiliated with or endorsed by Hevy.
        {contact && (
          <>
            {" "}
            Questions?{" "}
            <a href={contact} className="link">
              Get in touch
            </a>
            .
          </>
        )}
      </p>
    </main>
  );
}
