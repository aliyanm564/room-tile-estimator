// Fixed-window rate limits (pure logic). Counting happens atomically in Postgres
// (public.consume_rate_limits): all buckets pass and are counted, or nothing is counted.
// Windows are UTC hours / UTC days.

export type RateWindow = "hour" | "day";
export type LimitKind = "ip_analyses" | "company_analyses" | "global_analyses" | "ip_quotes";

export interface RateCheck {
  kind: LimitKind;
  bucket: string;
  window: RateWindow;
  limit: number;
}

export type RateResult = { allowed: true } | { allowed: false; check: RateCheck; retryAfterSeconds: number };

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export function windowStart(now: Date, window: RateWindow): Date {
  const size = window === "hour" ? HOUR : DAY;
  return new Date(Math.floor(now.getTime() / size) * size);
}

export function retryAfterSeconds(now: Date, window: RateWindow): number {
  const size = window === "hour" ? HOUR : DAY;
  const end = windowStart(now, window).getTime() + size;
  return Math.max(1, Math.ceil((end - now.getTime()) / 1000));
}

export function analysisChecks(o: {
  namespace?: string;
  ipHash: string;
  companyId: string | null;
  companyDailyLimit: number | null;
  ipPerHour: number;
  globalPerDay: number;
}): RateCheck[] {
  const checks: RateCheck[] = [{ kind: "ip_analyses", bucket: `ip:${o.ipHash}:analyze`, window: "hour", limit: o.ipPerHour }];
  if (o.companyId !== null && o.companyDailyLimit !== null) {
    checks.push({ kind: "company_analyses", bucket: `company:${o.companyId}:analyze`, window: "day", limit: o.companyDailyLimit });
  }
  checks.push({ kind: "global_analyses", bucket: "global:analyze", window: "day", limit: o.globalPerDay });
  const ns = o.namespace ?? "";
  return checks.map((c) => ({ ...c, bucket: ns + c.bucket }));
}

export function quoteChecks(o: { namespace?: string; ipHash: string; ipPerHour: number }): RateCheck[] {
  return [{ kind: "ip_quotes", bucket: `${o.namespace ?? ""}ip:${o.ipHash}:quote`, window: "hour", limit: o.ipPerHour }];
}

/** "about 40 minutes", "about 2 hours". */
export function humanWait(seconds: number): string {
  const minutes = Math.ceil(seconds / 60);
  if (minutes <= 1) return "a minute";
  if (minutes < 60) return `about ${minutes} minutes`;
  const hours = Math.round(minutes / 60);
  return hours === 1 ? "about an hour" : `about ${hours} hours`;
}

/** Plain-language message for a blocked request. */
export function limitMessage(kind: LimitKind, seconds: number): string {
  switch (kind) {
    case "ip_analyses":
      return `You've measured a lot of rooms in the last hour. Please try again in ${humanWait(seconds)}. You can still enter both wall measurements by hand.`;
    case "company_analyses":
      return "Room measuring from photos has reached today's limit for this company. Please try again tomorrow, enter both wall measurements by hand, or contact the company directly.";
    case "global_analyses":
      return "Room measuring from photos is unavailable for the rest of today. Please try again tomorrow, or enter both wall measurements by hand.";
    case "ip_quotes":
      return `Too many quote requests from this connection. Please try again in ${humanWait(seconds)}.`;
  }
}
