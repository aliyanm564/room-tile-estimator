import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { updateSession } from "@/lib/supabase/proxy";

// Refreshes the Supabase session for the company pages only. The existing app (/) and the public
// customer API routes (/api/c/...) don't use sessions, so they skip this.
export async function proxy(request: NextRequest) {
  const { response, userId } = await updateSession(request);
  const path = request.nextUrl.pathname;
  // Optimistic redirect; the page itself verifies again (getClaims) and reads data through RLS.
  if (!userId && path.startsWith("/company")) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    const redirect = NextResponse.redirect(url);
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    for (const h of ["cache-control", "expires", "pragma"]) {
      const v = response.headers.get(h);
      if (v) redirect.headers.set(h, v);
    }
    return redirect;
  }
  return response;
}

export const config = {
  matcher: ["/login", "/company/:path*"],
};
