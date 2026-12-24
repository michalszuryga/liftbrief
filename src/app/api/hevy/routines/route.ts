import { NextRequest } from "next/server";
import { createRoutine } from "@/lib/hevy-client";
import { readJson, withHevy } from "@/lib/hevy-route";
import { parseNewRoutine } from "@/lib/load";

/** Save a past workout as a new routine, for accounts that have none yet. */
export async function POST(req: NextRequest) {
  const body = await readJson(req);
  return withHevy(async (token) => ({
    routine: await createRoutine(token, parseNewRoutine(body?.routine)),
  }));
}
