import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

// ─── Route publik yang tidak memerlukan login ─────────────────────────────────
const PUBLIC_PREFIXES = [
  "/login",
  "/reset-password",
  "/daftar",
  "/evaluasi",
  "/verifikasi",
  "/api",
];

// ─── Route yang hanya boleh diakses saat BELUM login ─────────────────────────
const AUTH_ONLY_ROUTES = ["/login"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  let forwardedHeaders: Headers | null = null;

  if (process.env.NODE_ENV !== "production") {
    const origin = request.headers.get("origin");
    if (origin && origin !== "null") {
      try {
        const originHost = new URL(origin).host;
        const forwardedHost = request.headers.get("x-forwarded-host");
        if (originHost && originHost !== forwardedHost) {
          forwardedHeaders = new Headers(request.headers);
          forwardedHeaders.set("x-forwarded-host", originHost);
        }
      } catch {
        // Ignore malformed origin headers in development.
      }
    }
  }

  // Lightweight check: cukup cek keberadaan session cookie.
  // Validasi session asli (ke DB) tetap dilakukan di layout Server Component.
  const sessionCookie =
    request.cookies.get("better-auth.session_token") ??
    request.cookies.get("__Secure-better-auth.session_token");
  const isLoggedIn = !!sessionCookie;

  const isPublic =
    pathname === "/" ||
    PUBLIC_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(prefix + "/"),
    );

  // Belum login, akses halaman non-publik → redirect ke /login
  if (!isPublic && !isLoggedIn) {
    const loginUrl = new URL("/login", request.url);
    // Simpan tujuan asal agar bisa di-redirect balik setelah login
    loginUrl.searchParams.set("redirect", pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Sudah login, akses /login → redirect ke /dashboard
  if (AUTH_ONLY_ROUTES.includes(pathname) && isLoggedIn) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return forwardedHeaders
    ? NextResponse.next({ request: { headers: forwardedHeaders } })
    : NextResponse.next();
}

// Terapkan proxy ke semua route kecuali asset statis, file PWA, & API auth
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|favicon\\.png|iai-logo\\.png|manifest\\.webmanifest|sw\\.js|icons/|splash/|api/auth).*)",
  ],
};
