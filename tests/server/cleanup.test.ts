import { describe, expect, it } from "vitest";
import { selectExpiredPhotos, uploadDeadlinePassed, type PhotoCandidate } from "@/lib/server/cleanup";
import { handleCleanup, isAuthorizedCron } from "@/lib/server/handlers/cleanup";

const now = new Date("2026-12-30T12:00:00Z");
const photo = (id: string, deleteAfter: string | null, deletedAt: string | null = null): PhotoCandidate => ({
  id,
  storagePath: `c/q/${id}.jpg`,
  deletedAt,
  photosDeleteAfter: deleteAfter,
});

describe("photo cleanup selection", () => {
  it("selects only undeleted photos whose quote is past photos_delete_after", () => {
    const rows = [
      photo("expired", "2026-12-29T00:00:00Z"),
      photo("exactly-now", "2026-12-30T12:00:00Z"),
      photo("not-yet", "2026-12-31T00:00:00Z"),
      photo("already-deleted", "2026-12-01T00:00:00Z", "2026-12-02T00:00:00Z"),
      photo("no-retention", null),
    ];
    expect(selectExpiredPhotos(rows, now).map((p) => p.id)).toEqual(["expired", "exactly-now"]);
  });

  it("upload window is 1 hour from quote creation", () => {
    expect(uploadDeadlinePassed(new Date("2026-12-30T11:00:01Z"), now)).toBe(false);
    expect(uploadDeadlinePassed(new Date("2026-12-30T10:59:59Z"), now)).toBe(true);
  });
});

describe("cleanup route auth", () => {
  const secret = "c".repeat(40);
  const req = (auth?: string) => new Request("http://localhost/api/admin/cleanup-photos", { headers: auth ? { authorization: auth } : {} });

  it("requires Authorization: Bearer <CRON_SECRET>", () => {
    expect(isAuthorizedCron(req(`Bearer ${secret}`), secret)).toBe(true);
    expect(isAuthorizedCron(req(`Bearer ${secret}x`), secret)).toBe(false);
    expect(isAuthorizedCron(req(), secret)).toBe(false);
    expect(isAuthorizedCron(req("Bearer short"), "short")).toBe(false); // too-short secrets never authorize
  });

  it("401 without the secret, 500 when not configured; never touches the database", async () => {
    const noDb = () => {
      throw new Error("database must not be used");
    };
    expect((await handleCleanup(req("Bearer nope"), noDb, secret, now)).status).toBe(401);
    expect((await handleCleanup(req(`Bearer ${secret}`), noDb, undefined, now)).status).toBe(500);
  });
});
