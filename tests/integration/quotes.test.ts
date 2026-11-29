// Quote submission + photo upload through the real handlers and the real database/storage.
// The analyzer is a fake (no Anthropic calls).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { handleSubmitQuote, handleUploadPhotos } from "@/lib/server/handlers/quotes";
import { QUOTE_PHOTOS_BUCKET } from "@/lib/server/repo";
import { makeImage } from "../helpers/images";
import { validSubmission } from "../helpers/submission";
import { adminDb, createTestCompany, createTestMember, createTestProduct, integrationDeps, sweepTestData } from "./helpers";

const db = adminDb();
let A: { id: string; slug: string }, B: { id: string; slug: string };
let productA: string, inactiveA: string, productB: string;
let memberA: SupabaseClient, memberB: SupabaseClient;

beforeAll(async () => {
  A = await createTestCompany(db, { waste_pct: 0.1 });
  B = await createTestCompany(db);
  productA = await createTestProduct(db, A.id, { sqft_per_box: 20, material_price_per_sqft: 5, install_price_per_sqft: 3 });
  inactiveA = await createTestProduct(db, A.id, { active: false });
  productB = await createTestProduct(db, B.id);
  memberA = (await createTestMember(db, A.id)).client;
  memberB = (await createTestMember(db, B.id)).client;
});

afterAll(async () => {
  await sweepTestData();
});

const submit = async (slug: string, body: unknown, deps = integrationDeps()) => {
  const res = await handleSubmitQuote(new Request(`http://x/api/c/${slug}/quotes`, { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": "198.51.100.77" } }), slug, deps);
  return { status: res.status, body: await res.json() };
};

describe("quote submission (real database)", () => {
  it("recomputes totals server-side even when the browser sends fake prices", async () => {
    const res = await submit(A.slug, validSubmission({ productId: productA, totals: { totalCost: 1 }, product: { materialPricePerSqft: 0.01 } }));
    expect(res.status).toBe(201);
    const { data: q } = await db.from("quote_requests").select("product, totals, photos_status, photos_delete_after").eq("id", res.body.quoteId).single();
    expect(q!.product).toMatchObject({ id: productA, materialPricePerSqft: 5, installPricePerSqft: 3 });
    expect(q!.totals).toMatchObject({ materialCost: { likely: 700 }, installCost: { likely: 360 }, totalCost: { likely: 1060 } });
    expect(q!.photos_status).toBe("none");
    expect(q!.photos_delete_after).toBeNull();

    // Later price change: the submitted quote keeps its snapshot.
    await db.from("products").update({ material_price_per_sqft: 50 }).eq("id", productA);
    const { data: after } = await db.from("quote_requests").select("totals").eq("id", res.body.quoteId).single();
    expect(after!.totals).toMatchObject({ totalCost: { likely: 1060 } });
    await db.from("products").update({ material_price_per_sqft: 5 }).eq("id", productA);
  });

  it("rejects an inactive product and another company's product", async () => {
    for (const productId of [inactiveA, productB]) {
      const res = await submit(A.slug, validSubmission({ productId, submissionId: crypto.randomUUID() }));
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe("product_unavailable");
    }
  });

  it("quote rate limit per IP triggers", async () => {
    const deps = integrationDeps(undefined, { ipQuotesPerHour: 2 });
    expect((await submit(A.slug, validSubmission({ productId: productA, submissionId: crypto.randomUUID() }), deps)).status).toBe(201);
    expect((await submit(A.slug, validSubmission({ productId: productA, submissionId: crypto.randomUUID() }), deps)).status).toBe(201);
    const blocked = await submit(A.slug, validSubmission({ productId: productA, submissionId: crypto.randomUUID() }), deps);
    expect(blocked.status).toBe(429);
  });

  it("photos: uploaded per room into the private bucket; only the owning company can create signed URLs", async () => {
    const body = validSubmission({
      productId: productA,
      submissionId: crypto.randomUUID(),
      photoConsent: true,
      rooms: [{ name: "Bedroom", walls: { longerFt: 12, shorterFt: 10 }, analysis: null, photoCount: 1 }],
    });
    const created = await submit(A.slug, body);
    expect(created.status).toBe(201);
    const { data: q } = await db.from("quote_requests").select("photos_status, photos_delete_after, created_at").eq("id", created.body.quoteId).single();
    expect(q!.photos_status).toBe("uploading");
    expect(new Date(q!.photos_delete_after).getTime() - new Date(q!.created_at).getTime()).toBe(30 * 24 * 3600 * 1000);

    const form = new FormData();
    form.append("token", created.body.uploadToken);
    form.append("roomIndex", "0");
    form.append("images", new File([new Uint8Array(await makeImage({ width: 800, height: 600 }))], "p.jpg", { type: "image/jpeg" }));
    const up = await handleUploadPhotos(new Request("http://x", { method: "POST", body: form }), A.slug, created.body.quoteId, integrationDeps());
    expect(await up.json()).toEqual({ uploaded: 1, photosStatus: "complete" });

    const { data: photos } = await db.from("quote_photos").select("storage_path").eq("quote_id", created.body.quoteId);
    const path = photos![0].storage_path as string;
    expect(path.startsWith(`${A.id}/`)).toBe(true);

    // Company A (through RLS, with its own session) can create a short-lived signed URL; B can't.
    const signedA = await memberA.storage.from(QUOTE_PHOTOS_BUCKET).createSignedUrl(path, 600);
    expect(signedA.error).toBeNull();
    const fetched = await fetch(signedA.data!.signedUrl);
    expect(fetched.status).toBe(200);
    const signedB = await memberB.storage.from(QUOTE_PHOTOS_BUCKET).createSignedUrl(path, 600);
    expect(signedB.error).not.toBeNull();
    // The bucket is private: no public URL access.
    const { data: pub } = db.storage.from(QUOTE_PHOTOS_BUCKET).getPublicUrl(path);
    expect((await fetch(pub.publicUrl)).status).toBeGreaterThanOrEqual(400);
  });
});
