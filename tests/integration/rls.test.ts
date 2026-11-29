// Row-level security against the real dev database: company isolation + no anonymous access.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adminDb, anonDb, createTestCompany, createTestMember, createTestProduct, sweepTestData } from "./helpers";

const db = adminDb();
let A: { id: string }, B: { id: string };
let userA: SupabaseClient, staffA: SupabaseClient;
let productB: string, quoteB: string;

beforeAll(async () => {
  A = await createTestCompany(db);
  B = await createTestCompany(db);
  await createTestProduct(db, A.id);
  productB = await createTestProduct(db, B.id, { material_price_per_sqft: 9 });
  userA = (await createTestMember(db, A.id, "owner")).client;
  staffA = (await createTestMember(db, A.id, "staff")).client;
  const { data, error } = await db
    .from("quote_requests")
    .insert({ company_id: B.id, submission_id: crypto.randomUUID(), customer_name: "B customer", customer_email: "b@example.com", rooms: [], product: {}, totals: {} })
    .select("id")
    .single();
  if (error) throw error;
  quoteB = data.id;
});

afterAll(async () => {
  await sweepTestData();
});

describe("RLS: company isolation", () => {
  it("company A's user reads only A's products and none of B's quotes", async () => {
    const { data: products } = await userA.from("products").select("company_id");
    expect(products!.length).toBeGreaterThan(0);
    expect(products!.every((p) => p.company_id === A.id)).toBe(true);
    const { data: quotes } = await userA.from("quote_requests").select("id").eq("id", quoteB);
    expect(quotes).toEqual([]);
    const { data: companies } = await userA.from("companies").select("id");
    expect(companies!.map((c) => c.id)).toEqual([A.id]);
  });

  it("company A's user cannot update or delete B's products or quotes", async () => {
    const { data: upd } = await userA.from("products").update({ material_price_per_sqft: 0.5 }).eq("id", productB).select("id");
    expect(upd).toEqual([]);
    const { data: del } = await userA.from("products").delete().eq("id", productB).select("id");
    expect(del).toEqual([]);
    const { data: q } = await userA.from("quote_requests").update({ status: "closed" }).eq("id", quoteB).select("id");
    expect(q).toEqual([]);
    const { error: ins } = await userA.from("products").insert({ company_id: B.id, name: "Injected", type: "tile", material_price_per_sqft: 1 });
    expect(ins).not.toBeNull();
    // B's data is unchanged (checked with the secret key).
    const { data: still } = await db.from("products").select("material_price_per_sqft").eq("id", productB).single();
    expect(still!.material_price_per_sqft).toBe(9);
    const { data: qb } = await db.from("quote_requests").select("status").eq("id", quoteB).single();
    expect(qb!.status).toBe("new");
  });

  it("members can change only a quote's status, never its snapshot; staff can't edit company settings", async () => {
    const { data: own } = await db
      .from("quote_requests")
      .insert({ company_id: A.id, submission_id: crypto.randomUUID(), customer_name: "A customer", customer_phone: "4165550100", rooms: [], product: {}, totals: { totalCost: 100 } })
      .select("id")
      .single();
    const { data: ok } = await userA.from("quote_requests").update({ status: "contacted" }).eq("id", own!.id).select("status");
    expect(ok).toEqual([{ status: "contacted" }]);
    const { error: snap } = await userA.from("quote_requests").update({ totals: { totalCost: 1 } }).eq("id", own!.id);
    expect(snap).not.toBeNull(); // column-level grant: status only
    const { data: staffEdit } = await staffA.from("companies").update({ name: "Staff rename" }).eq("id", A.id).select("id");
    expect(staffEdit).toEqual([]);
    const { error: limitEdit } = await userA.from("companies").update({ daily_analysis_limit: 9999 }).eq("id", A.id);
    expect(limitEdit).not.toBeNull();
  });
});

describe("RLS: anonymous clients", () => {
  it("can't read any table directly (customers go through our server routes)", async () => {
    const anon = anonDb();
    for (const table of ["companies", "company_members", "platform_admins", "products", "quote_requests", "quote_photos", "analysis_log"]) {
      const { data, error } = await anon.from(table).select("*").limit(1);
      expect(error, table).not.toBeNull();
      expect(data, table).toBeNull();
    }
  });

  it("can't call the rate-limit functions", async () => {
    const { error } = await anonDb().rpc("consume_rate_limits", { p_buckets: ["x"], p_window_starts: [new Date().toISOString()], p_limits: [1] });
    expect(error).not.toBeNull();
  });
});
