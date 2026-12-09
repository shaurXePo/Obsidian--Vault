import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, safeEqual, safeNext, sessionToken } from "@/lib/auth";

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const next = safeNext(form.get("next"));
  const password = process.env.SITE_PASSWORD;
  const given = form.get("password");

  if (!password || typeof given !== "string" || !safeEqual(await sessionToken(given), await sessionToken(password))) {
    await new Promise((r) => setTimeout(r, 500)); // slow down guessing
    const back = new URL("/login", request.url);
    back.searchParams.set("next", next);
    back.searchParams.set("error", password ? "wrong" : "unset");
    return NextResponse.redirect(back, 303);
  }

  const res = NextResponse.redirect(new URL(next, request.url), 303);
  res.cookies.set(SESSION_COOKIE, await sessionToken(password), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
