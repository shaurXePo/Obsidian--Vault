import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, isValidSession } from "@/lib/auth";
import { VISITOR_COOKIE, isPublic, isVisitorId } from "@/lib/mode";

const OPEN_PATHS = new Set(["/login", "/api/login"]);

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  if (isPublic()) {
    if (isVisitorId(request.cookies.get(VISITOR_COOKIE)?.value)) return NextResponse.next();
    // First visit: give this browser a random id so its papers are kept apart from everyone else's.
    const id = crypto.randomUUID();
    request.cookies.set(VISITOR_COOKIE, id);
    const res = NextResponse.next({ request: { headers: request.headers } });
    res.cookies.set(VISITOR_COOKIE, id, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 365 });
    return res;
  }
  if (OPEN_PATHS.has(pathname)) return NextResponse.next();

  const password = process.env.SITE_PASSWORD;
  if (!password) {
    // Fail closed: a deployed copy without a password would publish the whole vault.
    if (process.env.NODE_ENV === "production") {
      return new NextResponse("SITE_PASSWORD is not set, so this site is locked.", { status: 503 });
    }
    return NextResponse.next();
  }

  if (await isValidSession(request.cookies.get(SESSION_COOKIE)?.value, password)) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  const login = new URL("/login", request.url);
  login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
