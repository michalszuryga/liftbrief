import { NextRequest, NextResponse } from "next/server";
import {
  OAUTH_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  encryptSession,
  getRequestOrigin,
  isHevyOAuthConfigured,
  sessionCookieOptions,
} from "@/lib/auth";
import { exchangeCodeForSession } from "@/lib/hevy-client";

export async function GET(req: NextRequest) {
  const origin = getRequestOrigin(req);
  const { searchParams } = req.nextUrl;

  const oauthError = searchParams.get("error");
  if (oauthError) {
    const res = NextResponse.redirect(
      new URL(`/?auth_error=${encodeURIComponent(oauthError)}`, origin)
    );
    res.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    return res;
  }

  if (!isHevyOAuthConfigured()) {
    return NextResponse.redirect(new URL("/?auth_error=not_configured", origin));
  }

  const code = searchParams.get("code");
  const state = searchParams.get("state");
  const expectedState = req.cookies.get(OAUTH_STATE_COOKIE_NAME)?.value;

  if (!code || !state || !expectedState || state !== expectedState) {
    const res = NextResponse.redirect(new URL("/?auth_error=invalid_state", origin));
    res.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    return res;
  }

  try {
    const session = await exchangeCodeForSession(code);
    const res = NextResponse.redirect(new URL("/", origin));
    res.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    res.cookies.set(
      SESSION_COOKIE_NAME,
      encryptSession(session),
      sessionCookieOptions()
    );
    return res;
  } catch (err) {
    console.error("OAuth callback error:", err);
    const res = NextResponse.redirect(
      new URL("/?auth_error=token_exchange_failed", origin)
    );
    res.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    return res;
  }
}
