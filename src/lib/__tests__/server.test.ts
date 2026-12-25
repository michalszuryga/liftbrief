import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST as loadRoute } from "@/app/api/hevy/load/route";
import { GET as bootstrapRoute } from "@/app/api/hevy/bootstrap/route";
import { decryptSession, encryptSession } from "../auth";
import { fetchExerciseData, keepLatestSessions, refreshSessionSingleFlight } from "../hevy-client";
import { applyLocally } from "../load";
import { HevyRoutine } from "../types";
import { ago, routineWith, session, three } from "./helpers";

let cookie: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (cookie ? { value: cookie } : undefined) }),
}));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
type Handler = (path: string, init: RequestInit) => Response | Promise<Response>;
function mockHevy(handler: Handler) {
  const mock = vi.fn(async (url: string | URL, init: RequestInit = {}) =>
    handler(String(url).replace("https://api.hevyapp.com", ""), init)
  );
  vi.stubGlobal("fetch", mock);
  return mock;
}
const post = (body: unknown) =>
  new NextRequest("http://localhost/api/hevy/load", { method: "POST", body: JSON.stringify(body) });

beforeEach(() => {
  process.env.HEVY_CLIENT_ID = "id";
  process.env.HEVY_CLIENT_SECRET = "secret";
  cookie = encryptSession({ at: "at", rt: "rt", exp: Date.now() + 3_600_000 });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("POST /api/hevy/load", () => {
  const edits = [{ position: 0, templateId: "t1", sets: [{ setIndex: 0, weight_kg: 95 }] }];

  /** A tiny Hevy: one routine that remembers what was PUT. */
  function hevyWith(routine: HevyRoutine) {
    let current = routine;
    const puts: unknown[] = [];
    mockHevy((_path, init) => {
      if (init.method === "PUT") {
        const body = JSON.parse(String(init.body));
        puts.push(body);
        current = applyLocally(current, edits, ago(0));
        return json({ routine: current });
      }
      return json({ routine: current });
    });
    return puts;
  }

  it("writes, verifies and returns a way back", async () => {
    const routine = routineWith(three({ weight_kg: 90, reps: 8 }));
    const puts = hevyWith(routine);
    const res = await loadRoute(
      post({ routineId: "r1", expectedUpdatedAt: routine.updated_at, edits })
    );
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(puts).toHaveLength(1);
    expect(data.verified).toBe(true);
    expect(data.undo[0].sets[0]).toEqual({ setIndex: 0, weight_kg: 90 });
  });

  it("writes nothing when the routine changed in Hevy meanwhile", async () => {
    const puts = hevyWith(routineWith(three({ weight_kg: 90, reps: 8 })));
    const res = await loadRoute(post({ routineId: "r1", expectedUpdatedAt: ago(50), edits }));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("routine_changed");
    expect(puts).toHaveLength(0);
  });

  /** Hevy where the write or the reading back goes wrong. */
  async function loadWith(put: "ok" | "saved, reply lost" | "not saved", readBack: boolean, echo = true) {
    const routine = routineWith(three({ weight_kg: 90, reps: 8 }));
    let current = routine;
    let wrote = false;
    mockHevy((_path, init) => {
      if (init.method === "PUT") {
        wrote = true;
        if (put !== "not saved") current = applyLocally(current, edits, ago(0));
        if (put !== "ok") return json({}, 502);
        return json(echo ? { routine: [current] } : {});
      }
      return wrote && !readBack ? json({}, 429) : json({ routine: current });
    });
    const res = await loadRoute(post({ routineId: "r1", expectedUpdatedAt: routine.updated_at, edits }));
    return { status: res.status, data: await res.json() };
  }

  it("still offers undo when the reading back fails", async () => {
    const { status, data } = await loadWith("ok", false);
    expect(status).toBe(200);
    expect(data.verified).toBe(true);
    expect(data.undo[0].sets[0].weight_kg).toBe(90);
  });

  it("notices a write that went through although the reply was lost", async () => {
    const { status, data } = await loadWith("saved, reply lost", true);
    expect(status).toBe(200);
    expect(data.undo).toHaveLength(1);
  });

  it("reports a write that did not go through", async () => {
    expect((await loadWith("not saved", true)).status).toBe(502);
  });

  it("says so when nobody can tell", async () => {
    for (const r of [await loadWith("saved, reply lost", false), await loadWith("ok", false, false)]) {
      expect(r.status).toBe(502);
      expect(r.data.error).toContain("Check the routine in Hevy");
    }
  });

  it("needs a session", async () => {
    cookie = undefined;
    const mock = mockHevy(() => json({}));
    const res = await loadRoute(post({ routineId: "r1", expectedUpdatedAt: ago(1), edits }));
    expect(res.status).toBe(401);
    expect(mock).not.toHaveBeenCalled();
  });
});

describe("errors", () => {
  it("keeps the session cookie on a 401 so a parallel tab is not signed out", async () => {
    mockHevy(() => json({}, 401));
    const res = await bootstrapRoute();
    expect(res.status).toBe(401);
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it("saves the rotated token even when the request itself fails", async () => {
    cookie = encryptSession({ at: "old", rt: "old", exp: Date.now() - 1 });
    vi.stubGlobal("fetch", async (url: string) =>
      String(url).includes("/api/token")
        ? json({ access_token: "new", refresh_token: "new-rt", expires_in: 3600 })
        : new Response("", { status: 429 })
    );
    const res = await bootstrapRoute();
    expect(res.status).toBe(429);
    const saved = /liftbrief_session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1];
    expect(decryptSession(decodeURIComponent(saved!))?.rt).toBe("new-rt");
  });

  it("loads the other exercises when one fails", async () => {
    mockHevy((path) => {
      if (path.includes("/exercise_history/bad")) return json({ error: "nope" }, 404);
      if (path.includes("/exercise_history/")) return json({ exercise_history: session(1, [{ reps: 5 }]) });
      return json({ id: "t1", title: "Bench", type: "weight_reps" });
    });
    const data = await fetchExerciseData("at", ["t1", "bad"]);
    expect(data.failedIds).toEqual(["bad"]);
    expect(data.historyByTemplate.t1).toHaveLength(1);
    expect(data.templates.t1.type).toBe("weight_reps");
  });

  it("retries reads once on a server error, never writes", async () => {
    let calls = 0;
    mockHevy(() => (++calls === 1 ? json({}, 502) : json({ exercise_history: [] })));
    await fetchExerciseData("at", ["t1"]);
    expect(calls).toBeGreaterThan(1);
  });
});

it("spends a single-use refresh token once", async () => {
  const mock = vi.fn(async () => {
    await new Promise((r) => setTimeout(r, 20));
    return json({ access_token: "a", refresh_token: "b", expires_in: 3600 });
  });
  vi.stubGlobal("fetch", mock);
  const expired = { at: "x", rt: "single-use", exp: Date.now() - 1000 };
  const [a, b] = await Promise.all([
    refreshSessionSingleFlight(expired),
    refreshSessionSingleFlight(expired),
  ]);
  expect(mock).toHaveBeenCalledTimes(1);
  expect([a.session.rt, b.session.rt]).toEqual(["b", "b"]);
});

it("sends only the latest sessions to the browser", () => {
  const entries = Array.from({ length: 40 }, (_, i) => session(i + 1, [{ reps: 5 }])).flat();
  const kept = keepLatestSessions(entries, 12);
  expect(kept).toHaveLength(12);
  expect(kept.some((e) => e.workout_start_time === ago(1))).toBe(true);
});
