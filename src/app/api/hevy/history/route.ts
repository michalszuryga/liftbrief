import { NextRequest, NextResponse } from "next/server";
import { fetchExerciseData } from "@/lib/hevy-client";
import { readJson, withHevy } from "@/lib/hevy-route";

export async function POST(req: NextRequest) {
  const body = await readJson(req);
  const ids = (Array.isArray(body?.templateIds) ? body.templateIds : [])
    .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
    .slice(0, 40);
  if (ids.length === 0) {
    return NextResponse.json({ error: "No exercises requested." }, { status: 400 });
  }
  return withHevy((token) => fetchExerciseData(token, ids));
}
