// Dashboard data layer against the real dev project, using signed-in OWNER and STAFF sessions
// (publishable key + session; RLS decides). The secret key is only used to set up and verify.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  changePassword,
  createProduct,
  DashboardError,
  deleteProduct,
  getMembership,
  listProducts,
  listQuotes,
  moveProduct,
  quotePhotoUrls,
  setProductVisible,
  setQuoteStatus,
  updateCompany,
  updateProduct,
} from "@/lib/dashboard/data";
import type { ProductInput } from "@/lib/dashboard/forms";
import { PUBLIC_ASSETS_BUCKET, QUOTE_PHOTOS_BUCKET } from "@/lib/storage-buckets";
import { makeImage } from "../helpers/images";
import { adminDb, anonDb, createTestCompany, createTestMember, sweepTestData } from "./helpers";

const db = adminDb();
let A: { id: string; slug: string }, B: { id: string };
let owner: SupabaseClient, staff: SupabaseClient, ownerB: SupabaseClient;
let staffEmail: string;

const input = (over: Partial<ProductInput> = {}): ProductInput => ({
  name: "Staff Oak",
  type: "hardwood",
  sizeLabel: '5" x 48"',
  sqftPerBox: 20,
  materialPricePerSqft: 4.99,
  installPricePerSqft: null,
  active: true,
  ...over,
});

async function upload(client: SupabaseClient, path: string) {
  const { error } = await client.storage.from(PUBLIC_ASSETS_BUCKET).upload(path, new Uint8Array(await makeImage({ width: 300, height: 200 })), { contentType: "image/jpeg" });
  if (error) throw error;
}
async function exists(path: string) {
  const folder = path.slice(0, path.lastIndexOf("/"));
  const { data } = await db.storage.from(PUBLIC_ASSETS_BUCKET).list(folder);
  return (data ?? []).some((f) => `${folder}/${f.name}` === path);
}

beforeAll(async () => {
  A = await createTestCompany(db);
  B = await createTestCompany(db);
  owner = (await createTestMember(db, A.id, "owner")).client;
  const s = await createTestMember(db, A.id, "staff");
  staff = s.client;
  staffEmail = s.email;
  ownerB = (await createTestMember(db, B.id, "owner")).client;
});

afterAll(async () => {
  // Public-asset files of the test companies (sweepTestData handles quote photos).
  for (const c of [A, B]) {
    for (const folder of ["products", "logo"]) {
      const { data } = await db.storage.from(PUBLIC_ASSETS_BUCKET).list(`${c.id}/${folder}`);
      if (data?.length) await db.storage.from(PUBLIC_ASSETS_BUCKET).remove(data.map((f) => `${c.id}/${folder}/${f.name}`));
    }
  }
  await sweepTestData();
});

describe("company settings", () => {
  it("the owner can edit; a replaced logo's old file is removed", async () => {
    const m = (await getMembership(owner, (await owner.auth.getUser()).data.user!.id))!;
    expect(m.role).toBe("owner");
    const first = `${A.id}/logo/first.jpg`;
    await upload(owner, first);
    await updateCompany(owner, m.company, { name: "Renamed Co", contactEmail: "hi@example.com", contactPhone: "555-0100", wastePct: 0.125 }, first);
    const { data: after } = await db.from("companies").select("name, waste_pct, logo_path, contact_phone").eq("id", A.id).single();
    expect(after).toEqual({ name: "Renamed Co", waste_pct: 0.125, logo_path: first, contact_phone: "555-0100" });

    const second = `${A.id}/logo/second.jpg`;
    await upload(owner, second);
    const m2 = (await getMembership(owner, (await owner.auth.getUser()).data.user!.id))!;
    await updateCompany(owner, m2.company, { name: "Renamed Co", contactEmail: null, contactPhone: null, wastePct: 0.1 }, second);
    expect(await exists(first)).toBe(false);
    expect(await exists(second)).toBe(true);
  });

  it("staff cannot change company settings", async () => {
    const m = (await getMembership(staff, (await staff.auth.getUser()).data.user!.id))!;
    expect(m.role).toBe("staff");
    await expect(updateCompany(staff, m.company, { name: "Staff rename", contactEmail: null, contactPhone: null, wastePct: 0.3 })).rejects.toThrow(DashboardError);
    const { data } = await db.from("companies").select("name").eq("id", A.id).single();
    expect(data!.name).not.toBe("Staff rename");
  });
});

describe("products (staff)", () => {
  it("staff can add, edit, hide, reorder and delete; replacing or deleting removes the old image file", async () => {
    const img1 = `${A.id}/products/one.jpg`;
    await upload(staff, img1);
    const id = await createProduct(staff, A.id, input(), img1);
    const second = await createProduct(staff, A.id, input({ name: "Staff Tile", type: "tile", sqftPerBox: null, installPricePerSqft: 6.5 }), null);

    let list = await listProducts(staff, A.id);
    expect(list.map((p) => p.name)).toEqual(["Staff Oak", "Staff Tile"]);
    expect(list[1]).toMatchObject({ sqft_per_box: null, install_price_per_sqft: 6.5 });

    const img2 = `${A.id}/products/two.jpg`;
    await upload(staff, img2);
    await updateProduct(staff, A.id, id, input({ name: "Staff Oak Plus", materialPricePerSqft: 5.49 }), img2);
    expect(await exists(img1)).toBe(false); // old image removed
    expect(await exists(img2)).toBe(true);

    await setProductVisible(staff, A.id, id, false);
    await moveProduct(staff, A.id, second, "up");
    list = await listProducts(staff, A.id);
    expect(list.map((p) => [p.name, p.active])).toEqual([
      ["Staff Tile", true],
      ["Staff Oak Plus", false],
    ]);
    expect(list.map((p) => p.sort_order)).toEqual([0, 1]);

    await deleteProduct(staff, A.id, id);
    expect(await exists(img2)).toBe(false); // deleted with the product
    expect((await listProducts(staff, A.id)).map((p) => p.name)).toEqual(["Staff Tile"]);
  });

  it("another company's member can't touch these products or reference these files", async () => {
    const id = await createProduct(staff, A.id, input({ name: "Private Oak" }), null);
    await expect(setProductVisible(ownerB, A.id, id, false)).rejects.toThrow(DashboardError);
    await expect(deleteProduct(ownerB, A.id, id)).resolves.toBeUndefined(); // not visible to B: nothing happens
    expect((await listProducts(staff, A.id)).some((p) => p.id === id)).toBe(true);
    await expect(createProduct(ownerB, B.id, input(), `${A.id}/products/x.jpg`)).rejects.toThrow(/doesn't belong/);
    const { error } = await ownerB.storage.from(PUBLIC_ASSETS_BUCKET).upload(`${A.id}/products/evil.jpg`, new Uint8Array(await makeImage()), { contentType: "image/jpeg" });
    expect(error).not.toBeNull();
  });
});

describe("quotes", () => {
  let quoteId: string;
  let path: string;

  beforeAll(async () => {
    const { data: q, error } = await db
      .from("quote_requests")
      .insert({ company_id: A.id, submission_id: crypto.randomUUID(), customer_name: "Inbox Customer", customer_email: "c@example.com", rooms: [{ photoCount: 1 }, { photoCount: 0 }], product: { name: "Oak" }, totals: { totalCost: { low: 1, likely: 2, high: 3 }, areaSqft: { likely: 120 } }, expected_photo_count: 1, photo_consent_at: new Date().toISOString() })
      .select("id")
      .single();
    if (error) throw error;
    quoteId = q.id;
    path = `${A.id}/${quoteId}/0-0.jpg`;
    await db.storage.from(QUOTE_PHOTOS_BUCKET).upload(path, new Uint8Array(await makeImage()), { contentType: "image/jpeg" });
    await db.from("quote_photos").insert({ quote_id: quoteId, company_id: A.id, room_index: 0, position: 0, storage_path: path, bytes: 100 });
  });

  it("the inbox lists quotes with room count, total and product name; filter by status", async () => {
    const all = await listQuotes(staff, A.id, null);
    const row = all.find((q) => q.id === quoteId)!;
    expect(row).toMatchObject({ customer_name: "Inbox Customer", room_count: 2, product_name: "Oak", status: "new", photos_status: "uploading" });
    expect(Number(row.total_likely)).toBe(2);
    expect((await listQuotes(staff, A.id, "closed")).some((q) => q.id === quoteId)).toBe(false);
  });

  it("status changes work; nothing else on a quote can be changed", async () => {
    await setQuoteStatus(staff, A.id, quoteId, "contacted");
    await setQuoteStatus(staff, A.id, quoteId, "new"); // and back
    await setQuoteStatus(owner, A.id, quoteId, "closed");
    const { data } = await db.from("quote_requests").select("status").eq("id", quoteId).single();
    expect(data!.status).toBe("closed");
    for (const change of [{ customer_name: "Edited" }, { totals: {} }, { product: {} }, { photos_status: "complete" }, { photos_delete_after: null }]) {
      const { error } = await owner.from("quote_requests").update(change).eq("id", quoteId);
      expect(error, JSON.stringify(change)).not.toBeNull();
    }
    await expect(setQuoteStatus(owner, A.id, quoteId, "archived" as "new")).rejects.toThrow();
  });

  it("signed photo URLs work only for the owning company", async () => {
    const photos = await quotePhotoUrls(staff, A.id, quoteId);
    expect(photos).toHaveLength(1);
    expect((await fetch(photos[0].url)).status).toBe(200);
    expect(await quotePhotoUrls(ownerB, A.id, quoteId)).toEqual([]); // B can't even see the rows
    const direct = await ownerB.storage.from(QUOTE_PHOTOS_BUCKET).createSignedUrl(path, 600);
    expect(direct.error).not.toBeNull();
    const anon = await anonDb().storage.from(QUOTE_PHOTOS_BUCKET).createSignedUrl(path, 600);
    expect(anon.error).not.toBeNull();
  });
});

describe("account", () => {
  it("changing the password needs the current one; the new one works for login", async () => {
    await expect(changePassword(staff, staffEmail, "wrong-password", "brand-new-password-1")).rejects.toMatchObject({ userMessage: "Your current password isn't right." });
    const { data: u } = await db.auth.admin.listUsers({ perPage: 200 });
    const user = u.users.find((x) => x.email === staffEmail)!;
    // Reset to a known password via admin, then change it through the dashboard code.
    await db.auth.admin.updateUserById(user.id, { password: "known-password-123" });
    await expect(changePassword(staff, staffEmail, "known-password-123", "brand-new-password-1")).resolves.toBeUndefined();
    const fresh = anonDb();
    expect((await fresh.auth.signInWithPassword({ email: staffEmail, password: "brand-new-password-1" })).error).toBeNull();
    expect((await anonDb().auth.signInWithPassword({ email: staffEmail, password: "known-password-123" })).error).not.toBeNull();
  });
});
