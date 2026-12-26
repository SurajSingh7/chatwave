import { NextResponse } from "next/server";

const AUTH_COOKIE = "chatwave_token";
const PROTECTED = ["/home", "/n/", "/users", "/roles", "/api-keys", "/settings", "/profile"];

// Optimistic check only (cookie present or not). The backend verifies the session on every API call.
export function proxy(request) {
  const { pathname } = request.nextUrl;
  const loggedIn = request.cookies.has(AUTH_COOKIE);

  if (pathname === "/") {
    return NextResponse.redirect(new URL(loggedIn ? "/home" : "/login", request.url));
  }
  if (!loggedIn && PROTECTED.some((p) => pathname.startsWith(p))) {
    return NextResponse.redirect(new URL("/login", request.url));
  }
  if (loggedIn && pathname === "/login") {
    return NextResponse.redirect(new URL("/home", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/login", "/home/:path*", "/n/:path*", "/users/:path*", "/roles/:path*", "/api-keys/:path*", "/settings/:path*", "/profile/:path*"],
};
