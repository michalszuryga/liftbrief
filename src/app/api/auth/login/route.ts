import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  OAUTH_STATE_COOKIE_NAME,
  buildHevyAuthorizeUrl,
  getRequestOrigin,
  isHevyOAuthConfigured,
} from "@/lib/auth";

export async function GET(req: NextRequest) {
  const origin = getRequestOrigin(req);

  if (!isHevyOAuthConfigured()) {
    return NextResponse.redirect(new URL("/?auth_error=not_configured", origin));
  }

  const state = crypto.randomBytes(16).toString("hex");
  const authorizeUrl = buildHevyAuthorizeUrl(origin, state);

  const res = NextResponse.redirect(authorizeUrl);
  res.cookies.set(OAUTH_STATE_COOKIE_NAME, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });
  return res;
}
