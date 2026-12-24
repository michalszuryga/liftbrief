import { NextRequest, NextResponse } from "next/server";
import { fetchRoutine, putRoutine } from "@/lib/hevy-client";
import { readJson, withHevy } from "@/lib/hevy-route";
import {
  RoutineMismatchError,
  parseEdits,
  sameRoutine,
  toPutBody,
  undoFor,
} from "@/lib/load";
import { LoadResponse } from "@/lib/types";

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
    await putRoutine(token, routineId, sent);
    const after = await fetchRoutine(token, routineId);
    return {
      routine: after,
      undo: undoFor(before, edits),
      verified: sameRoutine(sent, after),
    };
  });
}
