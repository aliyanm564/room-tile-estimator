// Secret-key Supabase client for Next.js server code (route handlers, server actions).
// "server-only" makes `next build` fail if any Client Component imports this module.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "./admin-core";
import { serverEnv } from "./env";

let client: SupabaseClient | undefined;

export function getAdminClient(): SupabaseClient {
  if (!client) {
    const env = serverEnv();
    client = createAdminClient(env.url, env.secretKey);
  }
  return client;
}
