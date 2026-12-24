import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";

export const SESSION_COOKIE_NAME = "liftbrief_session";
export const OAUTH_STATE_COOKIE_NAME = "liftbrief_oauth_state";

export interface StoredSession {
  at: string;
  rt: string;
  exp: number; // epoch ms
}

const DEV_FALLBACK_SECRET = "liftbrief-dev-only-secret-change-in-prod-32b";

function getDerivedKey(): Buffer {
  const secret = process.env.COOKIE_SECRET;
  if (!secret || secret.length < 16) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "COOKIE_SECRET must be set (>= 16 chars) in production."
      );
    }
    return crypto.createHash("sha256").update(DEV_FALLBACK_SECRET).digest();
  }
  return crypto.createHash("sha256").update(secret).digest();
}

export function encryptSession(session: StoredSession): string {
  const key = getDerivedKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(session), "utf8");
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64url");
}

export function decryptSession(token: string): StoredSession | null {
  try {
    const raw = Buffer.from(token, "base64url");
    if (raw.length < 29) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ciphertext = raw.subarray(28);
    const key = getDerivedKey();
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString("utf8");
    const parsed = JSON.parse(decrypted) as Partial<StoredSession>;
    if (
      typeof parsed.at !== "string" ||
      typeof parsed.rt !== "string" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    return { at: parsed.at, rt: parsed.rt, exp: parsed.exp };
  } catch {
    return null;
  }
}

export function isHevyOAuthConfigured(): boolean {
  // Without COOKIE_SECRET sign-in would only fail after the Hevy consent screen.
  const canStoreSession =
    process.env.NODE_ENV !== "production" ||
    (process.env.COOKIE_SECRET ?? "").length >= 16;
  return Boolean(
    process.env.HEVY_CLIENT_ID && process.env.HEVY_CLIENT_SECRET && canStoreSession
  );
}

export function getRedirectUri(origin: string): string {
  if (process.env.HEVY_REDIRECT_URI) {
    return process.env.HEVY_REDIRECT_URI;
  }
  return `${origin.replace(/\/$/, "")}/api/auth/callback`;
}

export function buildHevyAuthorizeUrl(origin: string, state: string): string {
  const clientId = process.env.HEVY_CLIENT_ID;
  if (!clientId) {
    throw new Error("HEVY_CLIENT_ID is not configured.");
  }
  const url = new URL("https://hevy.com/oauth/authorize");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", getRedirectUri(origin));
  url.searchParams.set("state", state);
  return url.toString();
}

export async function readSessionFromCookies(): Promise<StoredSession | null> {
  const store = await cookies();
  const raw = store.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;
  return decryptSession(raw);
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30, // 30 days
  };
}

/** Public origin of this request, also behind Vercel's proxy. */
export function getRequestOrigin(req: NextRequest): string {
  const host = req.headers.get("x-forwarded-host");
  if (!host) return req.nextUrl.origin;
  return `${req.headers.get("x-forwarded-proto") || "https"}://${host}`;
}
