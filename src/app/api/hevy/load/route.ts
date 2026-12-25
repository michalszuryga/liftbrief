import { NextRequest, NextResponse } from "next/server";
import { HevyApiError, fetchRoutine, putRoutine } from "@/lib/hevy-client";
import { readJson, withHevy } from "@/lib/hevy-route";
import {
  RoutineMismatchError,
  parseEdits,
  sameRoutine,
  toPutBody,
  undoFor,
} from "@/lib/load";
import { HevyRoutine, LoadResponse } from "@/lib/types";

/**
 * A failed reply is not a failed write. Hevy may have saved the routine before the
 * connection dropped, and then the lifter needs the undo, not an error.
 */
async function write(
  token: string,
  routineId: string,
  sent: ReturnType<typeof toPutBody>
): Promise<HevyRoutine> {
  let echoed: HevyRoutine | null = null;
  let failure: unknown = null;
  try {
    echoed = await putRoutine(token, routineId, sent);
  } catch (err) {
    // Hevy answered and said no: nothing was written.
    if (err instanceof HevyApiError && err.status < 500) throw err;
    failure = err;
  }
  const after = await fetchRoutine(token, routineId).catch(() => echoed);
  if (after && (!failure || sameRoutine(sent, after))) return after;
  if (after) throw failure;
  throw new HevyApiError(
    502,
    "Hevy did not confirm the change. Check the routine in Hevy, then tap Refresh here."
  );
}

/**
 * Write today's numbers into one routine. Also used for undo.
 * Read fresh, refuse if it changed, write, read back, compare.
 */
export async function POST(req: NextRequest) {
  const body = await readJson(req);
  const routineId = body?.routineId;
  const expected = body?.expectedUpdatedAt;
  if (typeof routineId !== "string" || !routineId || typeof expected !== "string") {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  return withHevy(async (token): Promise<LoadResponse> => {
    const edits = parseEdits(body?.edits);
    const before = await fetchRoutine(token, routineId);
    if (Date.parse(before.updated_at) !== Date.parse(expected)) {
      throw new RoutineMismatchError(
        "This routine was changed in Hevy in the meantime. Refresh to see the latest version."
      );
    }
    const sent = toPutBody(before, edits);
    const after = await write(token, routineId, sent);
    return {
      routine: after,
      undo: undoFor(before, edits),
      verified: sameRoutine(sent, after),
    };
  });
}
