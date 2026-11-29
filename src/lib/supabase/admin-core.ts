// The SECRET-key client (service_role: bypasses row-level security). Server code, scripts and
// integration tests only. Next.js code must import it through `./admin` (which adds "server-only"
// so importing it from a Client Component fails the build); scripts and tests import this file
// directly because "server-only" throws outside Next's server runtime.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export function createAdminClient(url: string, secretKey: string): SupabaseClient {
  if (typeof window !== "undefined") {
    throw new Error("The Supabase secret key must never be used in the browser.");
  }
  return createClient(url, secretKey, {
    // A server-side client acting as itself: no user session to store, refresh or read from a URL.
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
