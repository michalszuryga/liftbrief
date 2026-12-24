/** Browser side of our own API. */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string
  ) {
    super(message);
  }
}

/**
 * Hevy refresh tokens work once, so two requests must never refresh at the same
 * time. The lock is shared by every tab of this browser.
 */
async function oneAtATime<T>(run: () => Promise<T>): Promise<T> {
  if (typeof navigator !== "undefined" && navigator.locks) {
    return navigator.locks.request("liftbrief-api", run) as Promise<T>;
  }
  return run();
}

async function send(path: string, body?: unknown): Promise<Response> {
  try {
    return await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new ApiError(0, "You seem to be offline. Try again when you have a connection.");
  }
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  return oneAtATime(async () => {
    let res = await send(path, body);
    let data = (await res.json().catch(() => null)) as
      | (T & { error?: string; code?: string })
      | null;
    if (res.status === 401 && data?.code !== "signed_out") {
      // Another tab or server may have just rotated the token. Our cookie is
      // fresh by now, and a 401 means nothing was written, so retry once.
      await new Promise((r) => setTimeout(r, 400));
      res = await send(path, body);
      data = await res.json().catch(() => null);
    }
    if (!res.ok || !data) {
      throw new ApiError(
        res.status,
        data?.error ?? "Something went wrong. Try again.",
        data?.code
      );
    }
    return data;
  });
}
