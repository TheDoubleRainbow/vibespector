// Edge middleware. Nothing imports it; Next runs it by filename.
import type { NextRequest } from "next/server";

export function middleware(request: NextRequest) {
  return new Response(null, {
    status: 200,
    headers: { "x-fixture-path": request.nextUrl.pathname },
  });
}

export const config = {
  matcher: ["/dashboard/:path*"],
};
