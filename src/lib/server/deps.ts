// Production dependencies for the route handlers. Tests replace this module (vi.mock) or pass their
// own deps, so unit tests never touch Supabase or the Anthropic API.
import "server-only";
import { getAnalyzer, type RoomAnalyzer } from "@/lib/ai";
import { getAdminClient } from "@/lib/supabase/admin";
import { serverEnv, type ServerEnv } from "@/lib/supabase/env";
import { createSupabaseRepo, type Repo } from "./repo";

export interface ServerDeps {
  repo: Repo;
  analyzer: RoomAnalyzer;
  env: ServerEnv;
  now: () => Date;
  /** Prefix for rate-limit bucket names. Empty in production; integration tests use their own
   *  so test traffic never counts against the real limits. */
  rateLimitNamespace?: string;
}

export function getServerDeps(): ServerDeps {
  return { repo: createSupabaseRepo(getAdminClient()), analyzer: getAnalyzer(), env: serverEnv(), now: () => new Date() };
}
