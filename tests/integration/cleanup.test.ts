// Photo retention against real storage: only photos past photos_delete_after are deleted.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCleanup } from "@/lib/server/cleanup";
import { QUOTE_PHOTOS_BUCKET } from "@/lib/server/repo";
import { makeImage } from "../helpers/images";
import { adminDb, createTestCompany, sweepTestData } from "./helpers";

const db = adminDb();
let C: { id: string };

async function quoteWithPhoto(label: string) {
  const { data: q, error } = await db
    .from("quote_requests")
    .insert({ company_id: C.id, submission_id: crypto.randomUUID(), customer_name: label, customer_email: "c@example.com", rooms: [{ photoCount: 1 }], product: {}, totals: {}, expected_photo_count: 1, photo_consent_at: new Date().toISOString() })
    .select("id")
    .single();
  if (error) throw error;
  const path = `${C.id}/${q.id}/0-0.jpg`;
  const up = await db.storage.from(QUOTE_PHOTOS_BUCKET).upload(path, new Uint8Array(await makeImage()), { contentType: "image/jpeg" });
  if (up.error) throw up.error;
  await db.from("quote_photos").insert({ quote_id: q.id, company_id: C.id, room_index: 0, position: 0, storage_path: path, bytes: 100 });
  return { quoteId: q.id as string, path };
}

beforeAll(async () => {
  C = await createTestCompany(db);
});
afterAll(async () => {
  await sweepTestData();
});

describe("photo cleanup (real storage)", () => {
  it("deletes only expired photos (through the Storage API) and marks stalled uploads incomplete", async () => {
    const expired = await quoteWithPhoto("expired");
    const fresh = await quoteWithPhoto("fresh");
    const stalled = await quoteWithPhoto("stalled");
    // Expire one quote; make another look like its upload window closed (both via the secret key).
    await db.from("quote_requests").update({ photos_delete_after: new Date(Date.now() - 60_000).toISOString() }).eq("id", expired.quoteId);
    await db.from("quote_requests").update({ created_at: new Date(Date.now() - 2 * 3600_000).toISOString() }).eq("id", stalled.quoteId);
    await db.from("quote_requests").update({ photos_status: "complete" }).eq("id", fresh.quoteId);

    const report = await runCleanup(db, new Date());
    expect(report.photosDeleted).toBeGreaterThanOrEqual(1);

    const exists = async (path: string) => {
      const [folder, quote, file] = path.split("/");
      const { data } = await db.storage.from(QUOTE_PHOTOS_BUCKET).list(`${folder}/${quote}`);
      return (data ?? []).some((f) => f.name === file);
    };
    expect(await exists(expired.path)).toBe(false);
    expect(await exists(fresh.path)).toBe(true);
    expect(await exists(stalled.path)).toBe(true);

    const { data: rows } = await db.from("quote_photos").select("storage_path, deleted_at").in("storage_path", [expired.path, fresh.path, stalled.path]);
    const deletedAt = Object.fromEntries(rows!.map((r) => [r.storage_path, r.deleted_at]));
    expect(deletedAt[expired.path]).not.toBeNull();
    expect(deletedAt[fresh.path]).toBeNull();
    expect(deletedAt[stalled.path]).toBeNull();

    const { data: s } = await db.from("quote_requests").select("photos_status").eq("id", stalled.quoteId).single();
    expect(s!.photos_status).toBe("incomplete");
    const { data: f } = await db.from("quote_requests").select("photos_status").eq("id", fresh.quoteId).single();
    expect(f!.photos_status).toBe("complete");
  });
});
