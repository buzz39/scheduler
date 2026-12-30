import { NextResponse, type NextRequest } from "next/server";
import {
  fetchSessionUser,
  sessionCookieHeader,
  sessionCookieOptions,
} from "@/lib/backend/auth";
import { isBackendConfigured } from "@/lib/backend/config";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/composer",
  "/posts",
  "/calendar",
  "/queue",
  "/planner",
  "/accounts",
  "/groups",
  "/settings",
];

const AUTH_ROUTES = ["/login", "/signup", "/forgot-password"];

export async function middleware(request: NextRequest) {
  const demo = process.env.LINKFLOW_DEMO_MODE === "1" && process.env.NODE_ENV !== "production";
  const path = request.nextUrl.pathname;
  const isProtected = PROTECTED_PREFIXES.some((prefix) => path.startsWith(prefix));

  // Demo fixtures need no session at all, so never bounce between /login and
  // /dashboard in demo mode - even when a real backend is configured.
  if (demo) {
    return NextResponse.next();
  }

  if (!isBackendConfigured()) {
    if (path.startsWith("/setup")) return NextResponse.next();
    return NextResponse.redirect(new URL("/setup", request.url));
  }

  if (!isProtected && !AUTH_ROUTES.includes(path)) return NextResponse.next();

  const { user, cookie } = await fetchSessionUser(sessionCookieHeader(request.cookies.getAll()));

  let response = NextResponse.next();
  if (!user && isProtected) {
    const redirectUrl = new URL("/login", request.url);
    redirectUrl.searchParams.set("next", path);
    response = NextResponse.redirect(redirectUrl);
  } else if (user && AUTH_ROUTES.includes(path)) {
    response = NextResponse.redirect(new URL("/dashboard", request.url));
  }

  // The backend extends a session in use; keep the browser's copy in step.
  if (cookie) response.cookies.set(cookie.name, cookie.value, sessionCookieOptions(cookie));
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|favicon.svg|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map)$).*)",
  ],
};
