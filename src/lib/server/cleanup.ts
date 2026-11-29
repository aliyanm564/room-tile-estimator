// Photo retention + housekeeping (run by `npm run photos:cleanup` or the protected cleanup route;
// scheduling is wired up in the hosting phase):
//   1. Quotes still "uploading" more than 1 hour after creation → "incomplete" (some photos missing;
//      the quote itself stays valid).
//   2. Photos whose quote is past photos_delete_after (submission + 30 days) → removed through the
//      Storage API (never SQL: that would orphan the files), then marked deleted_at.
//   3. Rate-limit windows older than 2 days → purged.
import type { SupabaseClient } from "@supabase/supabase-js";
import { QUOTE_PHOTOS_BUCKET } from "./repo";

export const UPLOAD_DEADLINE_MS = 60 * 60 * 1000;
export const COUNTER_RETENTION_MS = 2 * 24 * 60 * 60 * 1000;
const STORAGE_REMOVE_MAX = 1000; // Storage API limit per remove() call

export interface PhotoCandidate {
  id: string;
  storagePath: string;
  deletedAt: string | null;
  photosDeleteAfter: string | null;
}

/** Pure: which photos are due for deletion at `now`. Never selects already-deleted photos. */
export function selectExpiredPhotos(rows: PhotoCandidate[], now: Date): PhotoCandidate[] {
  return rows.filter((r) => r.deletedAt === null && r.photosDeleteAfter !== null && new Date(r.photosDeleteAfter).getTime() <= now.getTime());
}

/** Pure: has a quote's upload window closed? */
export const uploadDeadlinePassed = (createdAt: Date, now: Date) => now.getTime() - createdAt.getTime() > UPLOAD_DEADLINE_MS;

export interface CleanupReport {
  incompleteMarked: number;
  photosDeleted: number;
  counterRowsPurged: number;
}

export async function runCleanup(admin: SupabaseClient, now: Date, { batchSize = 500 } = {}): Promise<CleanupReport> {
  // 1. Stalled uploads.
  const { data: stalled, error: e1 } = await admin
    .from("quote_requests")
    .update({ photos_status: "incomplete" })
    .eq("photos_status", "uploading")
    .lt("created_at", new Date(now.getTime() - UPLOAD_DEADLINE_MS).toISOString())
    .select("id");
  if (e1) throw new Error(`cleanup: marking incomplete uploads failed: ${e1.message}`);

  // 2. Expired photos, in batches.
  let photosDeleted = 0;
  for (;;) {
    const { data, error } = await admin
      .from("quote_photos")
      .select("id, storage_path, deleted_at, quote_requests!inner(photos_delete_after)")
      .is("deleted_at", null)
      .lte("quote_requests.photos_delete_after", now.toISOString())
      .limit(batchSize);
    if (error) throw new Error(`cleanup: listing expired photos failed: ${error.message}`);
    const candidates: PhotoCandidate[] = (data ?? []).map((r) => {
      const q = r.quote_requests as unknown as { photos_delete_after: string | null } | { photos_delete_after: string | null }[];
      return {
        id: r.id as string,
        storagePath: r.storage_path as string,
        deletedAt: r.deleted_at as string | null,
        photosDeleteAfter: (Array.isArray(q) ? q[0]?.photos_delete_after : q?.photos_delete_after) ?? null,
      };
    });
    const due = selectExpiredPhotos(candidates, now);
    if (due.length === 0) break;

    for (let i = 0; i < due.length; i += STORAGE_REMOVE_MAX) {
      const chunk = due.slice(i, i + STORAGE_REMOVE_MAX);
      const { error: rmError } = await admin.storage.from(QUOTE_PHOTOS_BUCKET).remove(chunk.map((p) => p.storagePath));
      if (rmError) throw new Error(`cleanup: removing photos from storage failed: ${rmError.message}`);
      const { error: markError } = await admin
        .from("quote_photos")
        .update({ deleted_at: now.toISOString() })
        .in(
          "id",
          chunk.map((p) => p.id),
        );
      if (markError) throw new Error(`cleanup: marking photos deleted failed: ${markError.message}`);
      photosDeleted += chunk.length;
    }
    if (due.length < batchSize) break;
  }

  // 3. Old rate-limit windows.
  const { data: purged, error: e3 } = await admin.rpc("purge_rate_limit_counters", {
    p_before: new Date(now.getTime() - COUNTER_RETENTION_MS).toISOString(),
  });
  if (e3) throw new Error(`cleanup: purging rate-limit counters failed: ${e3.message}`);

  const report = { incompleteMarked: stalled?.length ?? 0, photosDeleted, counterRowsPurged: typeof purged === "number" ? purged : 0 };
  console.log(
    `[cleanup] ${report.photosDeleted} expired photo(s) deleted, ${report.incompleteMarked} quote(s) marked "some photos missing", ${report.counterRowsPurged} old rate-limit row(s) purged`,
  );
  return report;
}
