import crypto from "node:crypto";
import { NextResponse } from "next/server";
import {
  SESSION_COOKIE_NAME,
  StoredSession,
  encryptSession,
  sessionCookieOptions,
} from "./auth";
import type { NewRoutine, toPutBody } from "./load";
import {
  HevyExerciseHistoryEntry,
  HevyExerciseTemplate,
  HevyPinnedNote,
  HevyRoutine,
  HevyUserInfo,
  HevyWorkout,
  HistoryResponse,
} from "./types";

const HEVY_API_BASE = "https://api.hevyapp.com";
const HEVY_TOKEN_URL = "https://hevy.com/api/token";
const TIMEOUT_MS = 10_000;

export class HevyApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

// Single-flight mutex keyed by SHA-256 of the refresh token so concurrent
// calls never send the same single-use Hevy refresh token twice.
const inFlightRefreshes = new Map<string, Promise<StoredSession>>();

function hashToken(rt: string): string {
  return crypto.createHash("sha256").update(rt).digest("hex");
}

export async function exchangeCodeForSession(code: string): Promise<StoredSession> {
  const clientId = process.env.HEVY_CLIENT_ID;
  const clientSecret = process.env.HEVY_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("HEVY_CLIENT_ID and HEVY_CLIENT_SECRET must be configured.");
  }

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    client_id: clientId,
    client_secret: clientSecret,
  });

  const res = await fetch(HEVY_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new HevyApiError(
      res.status,
      `Hevy token exchange failed (${res.status}): ${errText || res.statusText}`
    );
  }

  const data = (await res.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
  };

  return {
    at: data.access_token,
    rt: data.refresh_token,
    exp: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
}

export async function refreshSessionSingleFlight(
  session: StoredSession
): Promise<{ session: StoredSession; refreshed: boolean }> {
  // Refresh if expiring within 90 seconds
  if (Date.now() < session.exp - 90_000) {
    return { session, refreshed: false };
  }

  const key = hashToken(session.rt);
  let pending = inFlightRefreshes.get(key);
  if (!pending) {
    pending = (async () => {
      const clientId = process.env.HEVY_CLIENT_ID;
      const clientSecret = process.env.HEVY_CLIENT_SECRET;
      if (!clientId || !clientSecret) {
        throw new Error("Hevy OAuth credentials are not configured.");
      }
      const body = new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: session.rt,
        client_id: clientId,
        client_secret: clientSecret,
      });

      const res = await fetch(HEVY_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });

      if (res.status === 429 || res.status >= 500) {
        // Hevy is busy. The refresh token is probably still good, so keep it.
        throw new HevyApiError(503, "Hevy is not responding properly. Try again in a moment.");
      }
      if (!res.ok) {
        throw new HevyApiError(401, "Your Hevy connection expired. Connect again.");
      }

      const data = (await res.json()) as {
        access_token: string;
        refresh_token: string;
        expires_in: number;
      };

      return {
        at: data.access_token,
        rt: data.refresh_token,
        exp: Date.now() + (data.expires_in ?? 3600) * 1000,
      };
    })().finally(() => {
      inFlightRefreshes.delete(key);
    });

    inFlightRefreshes.set(key, pending);
  }

  const next = await pending;
  return { session: next, refreshed: true };
}

export function attachRefreshedCookieIfNeeded(
  res: NextResponse,
  session: StoredSession,
  refreshed: boolean
): NextResponse {
  if (refreshed) {
    res.cookies.set(
      SESSION_COOKIE_NAME,
      encryptSession(session),
      sessionCookieOptions()
    );
  }
  return res;
}

function messageFor(status: number, detail: string): string {
  if (status === 429) {
    return "Hevy is limiting requests right now. Wait a few minutes and try again.";
  }
  if (status === 401) return "Your Hevy connection expired. Connect again.";
  if (status === 403) {
    // Hevy sends a readable reason, e.g. the routine limit on free accounts.
    return detail || "LiftBrief is missing a Hevy permission for this. Connect again to grant it.";
  }
  if (status >= 500) return "Hevy is not responding properly. Try again in a moment.";
  return detail || `Hevy refused the request (${status}).`;
}

async function hevyFetch<T>(
  accessToken: string,
  path: string,
  init?: RequestInit
): Promise<T> {
  const isRead = !init?.method || init.method === "GET";
  // One quiet retry for reads. Writes are never repeated on our own.
  for (let attempt = 0; ; attempt++) {
    const canRetry = isRead && attempt === 0;
    let res: Response;
    try {
      res = await fetch(`${HEVY_API_BASE}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          ...(init?.headers ?? {}),
        },
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      if (canRetry) continue;
      throw new HevyApiError(504, "Could not reach Hevy. Check your connection and try again.");
    }
    if (res.status >= 500 && canRetry) continue;

    const text = await res.text().catch(() => "");
    if (!res.ok) {
      let detail = "";
      try {
        const body = JSON.parse(text) as { message?: string; error?: string };
        detail = body.message ?? body.error ?? "";
      } catch {
        // Empty or non-JSON error body, e.g. 429.
      }
      throw new HevyApiError(res.status, messageFor(res.status, detail));
    }
    return (text ? JSON.parse(text) : undefined) as T;
  }
}

/** Run tasks a few at a time: every user shares one rate limit per server IP. */
async function pooled<T, R>(
  items: T[],
  size: number,
  run: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await run(items[i]);
      }
    })
  );
  return results;
}

async function fetchPages<T>(
  accessToken: string,
  path: string,
  field: string,
  pageSize: number,
  maxPages: number
): Promise<{ items: T[]; truncated: boolean }> {
  type Page = { page_count?: number } & Record<string, unknown>;
  const load = (page: number) =>
    hevyFetch<Page>(accessToken, `${path}?page=${page}&pageSize=${pageSize}`);
  const read = (page: Page | undefined) => (page?.[field] as T[] | undefined) ?? [];

  const first = await load(1);
  const total = first?.page_count ?? 1;
  const rest = Array.from(
    { length: Math.max(0, Math.min(total, maxPages) - 1) },
    (_, i) => i + 2
  );
  const pages = await pooled(rest, 3, load);
  return {
    items: [first, ...pages].flatMap(read),
    truncated: total > maxPages,
  };
}

/** Older responses spell the field "supersets_id". Losing it would break supersets. */
function normalizeRoutine(routine: HevyRoutine): HevyRoutine {
  return {
    ...routine,
    exercises: (routine.exercises ?? []).map((ex) => ({
      ...ex,
      superset_id:
        ex.superset_id ??
        (ex as unknown as { supersets_id?: number | null }).supersets_id ??
        null,
      sets: ex.sets ?? [],
    })),
  };
}

export async function fetchUserInfo(accessToken: string): Promise<HevyUserInfo> {
  const res = await hevyFetch<{ data: HevyUserInfo }>(accessToken, "/v1/user/info");
  return res.data;
}

export async function fetchRoutines(accessToken: string, maxPages = 8) {
  const { items, truncated } = await fetchPages<HevyRoutine>(
    accessToken,
    "/v1/routines",
    "routines",
    10,
    maxPages
  );
  return { routines: items.map(normalizeRoutine), truncated };
}

export async function fetchRecentWorkouts(
  accessToken: string,
  maxPages = 2
): Promise<HevyWorkout[]> {
  const { items } = await fetchPages<HevyWorkout>(
    accessToken,
    "/v1/workouts",
    "workouts",
    10,
    maxPages
  );
  return items.map((w) => ({
    ...w,
    title: w.title ?? "",
    exercises: (w.exercises ?? []).map((ex) => ({ ...ex, sets: ex.sets ?? [] })),
  }));
}

export async function fetchPinnedNotes(
  accessToken: string,
  maxPages = 3
): Promise<HevyPinnedNote[]> {
  const { items } = await fetchPages<HevyPinnedNote>(
    accessToken,
    "/v1/pinned_notes",
    "pinned_notes",
    100,
    maxPages
  );
  return items;
}

/** Enough to spot a plateau and to skip sessions with another rep range. */
const SESSIONS_PER_EXERCISE = 12;

export function keepLatestSessions(
  entries: HevyExerciseHistoryEntry[],
  count = SESSIONS_PER_EXERCISE
): HevyExerciseHistoryEntry[] {
  const starts = new Map<string, number>();
  for (const e of entries) starts.set(e.workout_id, Date.parse(e.workout_start_time));
  const keep = new Set(
    [...starts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, count)
      .map(([id]) => id)
  );
  return entries.filter((e) => keep.has(e.workout_id));
}

/**
 * History and exercise type for each exercise. One broken exercise must not hide
 * the rest, so its id goes into failedIds. Auth and rate limit errors still stop.
 */
export async function fetchExerciseData(
  accessToken: string,
  templateIds: string[]
): Promise<HistoryResponse> {
  const result: HistoryResponse = {
    historyByTemplate: {},
    templates: {},
    failedIds: [],
  };
  const isFatal = (err: unknown) =>
    err instanceof HevyApiError && [401, 403, 429].includes(err.status);

  await pooled([...new Set(templateIds)], 4, async (id) => {
    const path = encodeURIComponent(id);
    try {
      const res = await hevyFetch<{ exercise_history?: HevyExerciseHistoryEntry[] }>(
        accessToken,
        `/v1/exercise_history/${path}`
      );
      result.historyByTemplate[id] = keepLatestSessions(res?.exercise_history ?? []);
    } catch (err) {
      if (isFatal(err)) throw err;
      result.failedIds.push(id);
      return;
    }
    try {
      result.templates[id] = await hevyFetch<HevyExerciseTemplate>(
        accessToken,
        `/v1/exercise_templates/${path}`
      );
    } catch (err) {
      // The type only refines the plan. Without it we read it off the sets.
      if (err instanceof HevyApiError && err.status === 429) throw err;
    }
  });
  return result;
}

/** Responses come as { routine } and, on some endpoints, as a one-element array. */
function unwrapRoutine(res: unknown): HevyRoutine | null {
  const inner = (res as { routine?: unknown } | undefined)?.routine ?? res;
  const routine = Array.isArray(inner) ? inner[0] : inner;
  return routine && typeof routine === "object" && "id" in routine
    ? normalizeRoutine(routine as HevyRoutine)
    : null;
}

export async function fetchRoutine(
  accessToken: string,
  routineId: string
): Promise<HevyRoutine> {
  const routine = unwrapRoutine(
    await hevyFetch(accessToken, `/v1/routines/${encodeURIComponent(routineId)}`)
  );
  if (!routine) throw new HevyApiError(404, "This routine no longer exists in Hevy.");
  return routine;
}

/** Returns the routine as Hevy echoes it, or null when the reply holds none. */
export async function putRoutine(
  accessToken: string,
  routineId: string,
  body: ReturnType<typeof toPutBody>
): Promise<HevyRoutine | null> {
  return unwrapRoutine(
    await hevyFetch(accessToken, `/v1/routines/${encodeURIComponent(routineId)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    })
  );
}

export async function createRoutine(
  accessToken: string,
  routine: NewRoutine
): Promise<HevyRoutine | null> {
  return unwrapRoutine(
    await hevyFetch(accessToken, "/v1/routines", {
      method: "POST",
      body: JSON.stringify({ routine: { ...routine, folder_id: null } }),
    })
  );
}
