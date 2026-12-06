import { NextResponse, type NextRequest } from "next/server";
import { LOGIN_PATH, isPublicPath } from "@/lib/auth/routes";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth/token";

// First line of defence: runs before every page, API route and server action.
// It only checks the signed cookie and never reads the database (the Next.js docs
// call this an "optimistic check"). Pages and actions check again with requireSession().
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const session = await verifySessionToken(
    request.cookies.get(SESSION_COOKIE)?.value,
    process.env.AUTH_SECRET,
  );

  if (pathname === LOGIN_PATH) {
    // Already signed in: skip the login form and go to Today.
    return session ? NextResponse.redirect(new URL("/", request.url)) : NextResponse.next();
  }
  if (session || isPublicPath(pathname)) {
    return NextResponse.next();
  }
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Please sign in first." }, { status: 401 });
  }
  return NextResponse.redirect(new URL(LOGIN_PATH, request.url));
}

export const config = {
  // Run on everything except Next.js build files and static files (icons, images, fonts...).
  matcher: [
    "/((?!_next/static|_next/image|.*\\.(?:ico|png|jpg|jpeg|gif|svg|webp|avif|txt|xml|woff2?)$).*)",
  ],
};
