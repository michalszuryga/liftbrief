# LiftBrief for Hevy

**Progressive overload that reads your notes, in a short briefing before you train.**

LiftBrief helps you progress on the Hevy routines you already run. It works out the next step for every exercise (2.5 kg more, one more rep, or hold back), says why in one sentence, and loads the numbers into your routine.

Sets and reps do not tell the whole story, so it also reads your notes. If you wrote that your shoulder hurt or that you trained in another gym, the plan changes, and the briefing tells you before your first set.

![Today's plan for a push day, with the values that changed highlighted](docs/screenshots/2-plan.png)

Try it: https://liftbrief.vercel.app (sample data works without an account)

## Where the idea comes from

I log every workout in Hevy. Next to it I keep an AI app open, and before each session I ask it for a pre-workout briefing: how did it go last time, is there anything to watch, what should I aim for today?

That briefing helps me, but it lives in a different app from my training log, and I have to ask for it every time. LiftBrief is that habit turned into a tool. Open it, pick the routine, and the briefing is already there, written from your own sets and notes. One tap puts the plan into Hevy.

## The problem

When you start a routine, Hevy already shows your previous sets. You know what you did. The open question is what to do now.

Is it time for more weight, and how much? One more rep first? Was last week's sore shoulder a reason to wait? Three workouts at the same weight, so push or back off? Without a clear answer it is easy to repeat the same numbers for months.

LiftBrief answers that for every exercise, using your sets, your rep range, your RPE and your notes, and it shows the reason so you can disagree.

## How it works

1. **Connect with Hevy.** Pick a routine. The one that comes next in your split is on top.
2. **Read the briefing.** What goes up or down today and why, what to be careful with because of your own notes, what was better or weaker last time, and your warm-up.
3. **Check the plan.** Every exercise shows last time next to today, with the changes highlighted and one sentence that says why.
4. **Tap Load into Hevy.** You see each change first and can leave exercises out. One tap undoes it.

No routines yet? LiftBrief plans from your recent workouts and can save the result as a new routine.

## How it decides

Fixed rules, no AI. The same log always gives the same plan.

| What it finds in your log | What it suggests |
| --- | --- |
| Every set reached the top of the rep range | One weight step up, back to the bottom of the range |
| Not there yet | One more rep in total, on your weakest set |
| All reps done, but at RPE 9.5 or higher | The same once more, then up |
| Your last workout has a note about pain | The same again, and it quotes your note |
| You noted pain in a body part on another exercise | No increase on exercises that load the same area, until you do them again without a note |
| A note about another gym, or a machine that suddenly loads at least 1.5 times and 10 kg more | That workout is left out and today builds on your usual machine. One switch counts it again |
| You changed the routine to another rep range | An estimate from your last sets, on the safe side |
| Lighter and fewer reps than usual | Builds on that day instead of jumping back |
| You cut a sore exercise short | No increase, and it reminds you how many sets you did |
| Three workouts without progress | About 10% lighter |
| Four weeks or more since the last time | About 10% lighter, 20% after three months, 30% after six |
| The last session was in another rep range | Uses the last comparable session, or converts carefully |
| Assisted machines | Less help counts as progress |
| Fewer than two thirds of the sets done | The same again until you finish them |
| Cardio and carries | Shown for reference, never changed |

The weight step follows the jumps you have made before on that exercise. Notes are read in English, Polish and Spanish, by word lists, so an unusual phrase can be missed.

You can change the weight, rep range and weight step for each exercise.

### Training away from home

The same machine can feel twice as light in another gym. When I travel, that turns into a record I cannot repeat at home, and a target that would be too heavy. LiftBrief leaves such workouts out of the plan and tells you so in the briefing, with a switch to count them if the jump was real. Barbells and dumbbells always count, because they weigh the same everywhere. It does not change your workouts or records in Hevy.

## What it will not do

- It never writes to Hevy on its own. It writes when you tap Load, Save or Undo.
- It does not touch warm-ups, drop sets, supersets, rest times, rep ranges or the notes on your exercises.
- If the routine changed in Hevy after you opened LiftBrief, it stops, reloads and shows you the new version.
- After writing, it reads the routine back and tells you if anything differs from what it sent.

## Privacy

There is no database and no analytics. The Hevy tokens live in an AES-256-GCM encrypted, `httpOnly` cookie. Workouts pass through the server and are not stored or logged. The in-app privacy page has the details.

## Run it

Needs Node 22 or newer.

```bash
npm install
npm run dev
```

The sample data works without any setup. To connect real accounts:

1. Create an OAuth app at [developers.hevy.com/apps](https://developers.hevy.com/apps) with the scopes `read-workout`, `modify-routine`, `read-exercise` and `read-profile`.
2. Add the redirect URI `http://localhost:3000/api/auth/callback`, plus `https://<your-domain>/api/auth/callback` for production.
3. Copy `.env.example` to `.env.local` and fill it in.

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

## Code map

| Path | What is there |
| --- | --- |
| `src/lib/engine.ts` | The rules: past sessions in, today's plan out |
| `src/lib/notes.ts`, `src/lib/briefing.ts` | Reads the lifter's notes and writes the briefing |
| `src/lib/load.ts` | Turns a plan into the smallest possible routine edit, and its undo |
| `src/lib/hevy-client.ts` | Hevy API calls, paging, timeouts, single-flight token refresh |
| `src/app/api/hevy/*` | Server routes, the only place that sees the tokens |
| `src/components/*` | The interface |

Hevy's limit of 1,000 requests per 5 minutes is shared by everyone on the same server, so LiftBrief reads only the exercises in the routine you are looking at.

---

Built with the Hevy API. LiftBrief is an independent companion app, not affiliated with or endorsed by Hevy.
