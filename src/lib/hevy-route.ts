import { NextResponse } from "next/server";
import { readSessionFromCookies } from "./auth";
import {
  HevyApiError,
  attachRefreshedCookieIfNeeded,
  refreshSessionSingleFlight,
} from "./hevy-client";
import { RoutineMismatchError } from "./load";

const noStore = { headers: { "Cache-Control": "no-store" } };

function fail(status: number, error: string, code?: string) {
  return NextResponse.json({ error, code }, { status, ...noStore });
}

/**
 * Shared wrapper for every Hevy route: read the session, refresh it when needed,
 * run the handler, translate errors.
 *
 * The cookie is never cleared here. Refresh tokens work once, so when two tabs
 * refresh at the same moment on different servers the loser gets a 401 while the
 * winner's cookie is already good. The browser retries once with the new cookie.
 */
export async function withHevy(
  run: (accessToken: string) => Promise<unknown>
): Promise<NextResponse> {
  const stored = await readSessionFromCookies();
  if (!stored) return fail(401, "Connect your Hevy account first.", "signed_out");

  let auth: Awaited<ReturnType<typeof refreshSessionSingleFlight>>;
  try {
    auth = await refreshSessionSingleFlight(stored);
  } catch (err) {
    if (err instanceof HevyApiError) return fail(err.status, err.message);
    console.error("Token refresh failed:", err instanceof Error ? err.message : err);
    return fail(502, "Could not reach Hevy. Try again in a moment.");
  }

  // The old refresh token is spent, so the new one is saved even if `run` fails.
  const finish = (res: NextResponse) =>
    attachRefreshedCookieIfNeeded(res, auth.session, auth.refreshed);
  try {
    return finish(NextResponse.json(await run(auth.session.at), noStore));
  } catch (err) {
    if (err instanceof HevyApiError) return finish(fail(err.status, err.message));
    if (err instanceof RoutineMismatchError) {
      return finish(fail(409, err.message, "routine_changed"));
    }
    console.error("Hevy route failed:", err instanceof Error ? err.message : err);
    return finish(fail(500, "Something went wrong on our side. Try again."));
  }
}

export async function readJson(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
