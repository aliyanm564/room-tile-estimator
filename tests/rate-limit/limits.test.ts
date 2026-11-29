import { describe, expect, it } from "vitest";
import { analysisChecks, humanWait, limitMessage, quoteChecks, retryAfterSeconds, windowStart } from "@/lib/rate-limit/limits";
import { createFakeRepo, seedState } from "../helpers/fake-repo";

describe("rate-limit windows", () => {
  const now = new Date("2026-11-29T15:20:30Z");
  it("UTC hour and day windows", () => {
    expect(windowStart(now, "hour").toISOString()).toBe("2026-11-29T15:00:00.000Z");
    expect(windowStart(now, "day").toISOString()).toBe("2026-11-29T00:00:00.000Z");
    expect(retryAfterSeconds(now, "hour")).toBe(39 * 60 + 30);
    expect(retryAfterSeconds(now, "day")).toBe(8 * 3600 + 39 * 60 + 30);
  });

  it("friendly waits", () => {
    expect(humanWait(30)).toBe("a minute");
    expect(humanWait(39 * 60 + 30)).toBe("about 40 minutes");
    expect(humanWait(3600)).toBe("about an hour");
    expect(humanWait(8.6 * 3600)).toBe("about 9 hours");
    expect(limitMessage("ip_quotes", 600)).toBe("Too many quote requests from this connection. Please try again in about 10 minutes.");
  });

  it("analysis checks: IP/hour, company/day (company routes only), global/day", () => {
    const company = analysisChecks({ ipHash: "h", companyId: "c1", companyDailyLimit: 50, ipPerHour: 20, globalPerDay: 100 });
    expect(company.map((c) => [c.kind, c.bucket, c.window, c.limit])).toEqual([
      ["ip_analyses", "ip:h:analyze", "hour", 20],
      ["company_analyses", "company:c1:analyze", "day", 50],
      ["global_analyses", "global:analyze", "day", 100],
    ]);
    const legacy = analysisChecks({ ipHash: "h", companyId: null, companyDailyLimit: null, ipPerHour: 20, globalPerDay: 100 });
    expect(legacy.map((c) => c.kind)).toEqual(["ip_analyses", "global_analyses"]);
    expect(quoteChecks({ ipHash: "h", ipPerHour: 5 })).toEqual([{ kind: "ip_quotes", bucket: "ip:h:quote", window: "hour", limit: 5 }]);
  });

  it("all-or-nothing: a request blocked by one bucket is not counted in the others (same rule as the SQL function)", async () => {
    const state = seedState();
    const repo = createFakeRepo(state, () => now);
    const checks = analysisChecks({ ipHash: "h", companyId: "c1", companyDailyLimit: 2, ipPerHour: 20, globalPerDay: 100 });
    expect((await repo.consumeRateLimits(checks, now)).allowed).toBe(true);
    expect((await repo.consumeRateLimits(checks, now)).allowed).toBe(true);
    const third = await repo.consumeRateLimits(checks, now);
    expect(third).toMatchObject({ allowed: false, check: { kind: "company_analyses" } });
    expect([...state.counters.values()]).toEqual([2, 2, 2]);
    // A new UTC day resets the daily bucket.
    expect((await repo.consumeRateLimits(checks, new Date("2026-11-30T00:00:01Z"))).allowed).toBe(true);
  });
});
