// Supabase client for Server Components, Server Actions and Route Handlers, acting AS THE LOGGED-IN
// USER (publishable key + the user's session cookie), so row-level security applies.
// Create a new one per request (the cookie store and the cache headers are per request).
import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { publicEnv } from "./env";

export async function createServerSupabase() {
  const cookieStore = await cookies();
  const { url, publishableKey } = publicEnv();
  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) cookieStore.set(name, value, options);
        } catch {
          // Called from a Server Component, which can't set cookies. Safe to ignore: the proxy
          // (src/proxy.ts) refreshes the session and writes the cookies on the response.
        }
      },
    },
  });
}
