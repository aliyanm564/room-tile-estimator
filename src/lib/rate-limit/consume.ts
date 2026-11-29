import type { SupabaseClient } from "@supabase/supabase-js";
import { UserFacingError } from "@/lib/errors";
import { limitMessage, retryAfterSeconds, windowStart, type RateCheck, type RateResult } from "./limits";

export class RateLimitError extends UserFacingError {
  constructor(
    readonly check: RateCheck,
    readonly retryAfter: number,
  ) {
    super("rate_limited", limitMessage(check.kind, retryAfter), 429, `rate limit hit: ${check.kind} (${check.bucket})`);
  }
}

export function throwIfBlocked(r: RateResult): void {
  if (!r.allowed) throw new RateLimitError(r.check, r.retryAfterSeconds);
}

/** Counts one request in every bucket, or in none if any is full (atomic, in Postgres). */
export async function consumeRateLimits(admin: SupabaseClient, checks: RateCheck[], now: Date): Promise<RateResult> {
  const { data, error } = await admin.rpc("consume_rate_limits", {
    p_buckets: checks.map((c) => c.bucket),
    p_window_starts: checks.map((c) => windowStart(now, c.window).toISOString()),
    p_limits: checks.map((c) => c.limit),
  });
  if (error) throw new Error(`consume_rate_limits failed: ${error.message}`);
  const row = (Array.isArray(data) ? data[0] : data) as { allowed: boolean; blocked_index: number | null } | undefined;
  if (!row) throw new Error("consume_rate_limits returned no row");
  if (row.allowed) return { allowed: true };
  const check = checks[row.blocked_index ?? 0];
  return { allowed: false, check, retryAfterSeconds: retryAfterSeconds(now, check.window) };
}
